from contextlib import nullcontext
from pathlib import Path
from typing import Literal

from github import Github
from pygit2 import (GIT_CHECKOUT_FORCE, GIT_DELTA_DELETED,
                    GIT_MERGE_ANALYSIS_FASTFORWARD, GIT_MERGE_ANALYSIS_NORMAL,
                    GIT_MERGE_ANALYSIS_UP_TO_DATE, GIT_STATUS_INDEX_DELETED,
                    GIT_STATUS_INDEX_MODIFIED, GIT_STATUS_INDEX_NEW,
                    GIT_STATUS_WT_DELETED, GIT_STATUS_WT_MODIFIED,
                    GIT_STATUS_WT_NEW, Commit, GitError, Oid, RemoteCallbacks,
                    Repository, Signature, UserPass, Index)
from pygit2.enums import MergeFavor

import app.services.git.utils as utils
from app.core.config import settings
from app.db.schemas.user import UserBase
from app.services.directories.index import DirectoryIndex
from app.services.git.checkout import checkout_lock
from app.services.git.github_pull_requests import GithubPullRequests
from app.services.git.publication import (PublicationPlan,
                                          build_publication_plan)
from app.services.publications.store import PublicationStore
from app.services.tags.store import TagStore


class GitManager:
    _protected_branches = ("published", "unpublished")
    _git_status = (
        GIT_STATUS_INDEX_NEW,
        GIT_STATUS_INDEX_MODIFIED,
        GIT_STATUS_INDEX_DELETED,
        GIT_STATUS_WT_MODIFIED,
        GIT_STATUS_WT_NEW,
        GIT_STATUS_WT_DELETED,
    )

    def __init__(self, published: Path, unpublished: Path, user: UserBase) -> None:
        self.user = user
        self.published: Repository = Repository(published)
        self.unpublished: Repository = Repository(unpublished)
        self.author: Signature = Signature(name=user.username, email=user.email)
        self.committer: Signature = Signature(name=settings.GITHUB_USERNAME, email=settings.GITHUB_EMAIL)
        github = Github(settings.GITHUB_TOKEN, per_page=100)
        self.pull_requests = GithubPullRequests(github, settings.GITHUB_REPO)
        self.repo_owner: str = settings.GITHUB_REPO.split("/")[0]

    @staticmethod
    def _unpublished_fetch_refspecs(branch_name: str, remote_name: str) -> list[str]:
        # Only track the active unpublished branch and published baseline so
        # routine commits never pull hundreds of unrelated PR branches.
        branches = list(dict.fromkeys((branch_name, "published")))
        return [f"+refs/heads/{name}:refs/remotes/{remote_name}/{name}" for name in branches]

    def pull(
        self, branch: Repository = "published", force: bool = False, remote_name: str = "origin",
        fail_on_conflict: bool = False,
    ) -> list[Path] | None:
        if not branch:
            raise GitError(f"Branch {branch} not found")
        for remote in branch.remotes:
            if remote.name == remote_name:
                work = Path(branch.workdir).resolve()
                unpublished = work == Path(self.unpublished.workdir).resolve()
                if unpublished:
                    remote.fetch(refspecs=self._unpublished_fetch_refspecs(branch.head.shorthand, remote_name))
                else:
                    remote.fetch()
                # Fetch only updates remote refs/objects. Recover the local pair and
                # read HEAD under the checkout lock before deciding how to merge.
                lock = checkout_lock(work) if unpublished else nullcontext()
                with lock:
                    if unpublished:
                        # A checkout-wide update can replace either domain's files.
                        PublicationStore(work).recover()
                        TagStore(work).recover()
                        from app.services.publication_documents.store import recover_all
                        recover_all(work)
                    branch.state_cleanup()
                    branch_name = branch.head.shorthand
                    remote_hash_id = branch.lookup_reference(f"refs/remotes/{remote_name}/{branch_name}").target
                    modified_files = self.get_filenames_from_diff(
                        str(branch.revparse_single("HEAD").id), remote_hash_id, branch
                    )
                    merge_result = 0 if force else branch.merge_analysis(remote_hash_id)[0]
                    if not force and merge_result & GIT_MERGE_ANALYSIS_UP_TO_DATE:
                        branch.state_cleanup()
                        return modified_files

                    changes = nullcontext()
                    if branch == self.unpublished:
                        directory_index = DirectoryIndex(Path(branch.workdir))
                        affected = (
                            {directory_index.root} if force else
                            {directory_index.root / path.parent for path in modified_files}
                        )
                        changes = directory_index.changes(affected, recursive=True)
                    with changes:
                        if force:
                            branch.checkout_tree(branch.get(remote_hash_id), strategy=GIT_CHECKOUT_FORCE)
                            branch.head.set_target(remote_hash_id)
                            branch.state_cleanup()
                            return modified_files
                        if merge_result & GIT_MERGE_ANALYSIS_FASTFORWARD:
                            try:
                                branch.checkout_tree(branch.get(remote_hash_id))
                                head_ref = branch.lookup_reference(f"refs/heads/{branch_name}")
                                head_ref.set_target(remote_hash_id)
                            except KeyError:
                                branch.create_branch(branch_name, branch.get(remote_hash_id))
                            branch.head.set_target(remote_hash_id)
                            branch.state_cleanup()
                            return modified_files
                        elif merge_result & GIT_MERGE_ANALYSIS_NORMAL:
                            if fail_on_conflict:
                                base = branch.merge_base(branch.head.target, remote_hash_id)
                                merged = branch.merge_trees(base, branch.head.target, remote_hash_id)
                                if merged.conflicts:
                                    # Check before modifying the index or working files.
                                    raise ValueError("Git sync conflicts with origin/unpublished. Resolve the Git conflict before retrying sync.")
                                # Merge committed trees, not the shared index: an
                                # unrelated staged edit must remain uncommitted.
                                tree_id = merged.write_tree(branch)
                                tree = branch[tree_id]
                                local = branch.head.peel(Commit)
                                paths = [patch.delta.new_file.path for patch in branch.diff(local.tree, tree)]
                                if paths:
                                    branch.checkout_tree(tree, paths=paths)
                                branch.create_commit(
                                    "HEAD", self.author, self.committer,
                                    f"Merged origin/{branch_name} into {branch_name}",
                                    tree_id, [local.id, remote_hash_id],
                                )
                                branch.state_cleanup()
                                return modified_files
                            branch.merge(remote_hash_id, favor=MergeFavor.NORMAL if fail_on_conflict else MergeFavor.OURS)
                            if branch.index.conflicts:
                                conflicts = [conflict for conflict in branch.index.conflicts]
                                branch.state_cleanup()
                                raise GitError(
                                    f"'origin/{branch_name}' has local conflict and should be resolved first."
                                    f" Use force=True to ignore this error and override all local changes with remote."
                                    f" Conflicts in {conflicts}"
                                )
                            tree = branch.index.write_tree()
                            commit_message = f"Merged origin/{branch_name} into {branch.head.shorthand}"
                            branch.create_commit(
                                "HEAD", self.author, self.committer, commit_message, tree, [branch.head.target, remote_hash_id]
                            )
                            branch.state_cleanup()
                            return modified_files
                        else:
                            branch.state_cleanup()
                            raise GitError(f"Unexpected merge behaviour")

    def checkout(self, name: str = "published", force: bool = False) -> None:
        self.published.remotes["origin"].fetch(prune=True)
        if not self.published.branches.get(name):
            self.create_local_branch(name)
        ref = self.published.lookup_reference(f"refs/heads/{name}")
        if force:
            self.published.checkout_tree(ref.peel(Commit), strategy=GIT_CHECKOUT_FORCE)
            self.published.head.set_target(ref.target)
        self.published.checkout(ref)

    def copy_files(self, file_paths: list[Path] | None = None) -> list[Path]:
        paths: list[Path] = file_paths or []
        changed_files = [path for path in paths if self.has_changes("unpublished", path)]
        for path in changed_files:
            file_content: bytes | None = GitManager.read_file(self.unpublished, path)
            GitManager.write_file(Path(self.published.workdir) / path, file_content)
        if not GitManager.add(self.published, changed_files):
            return []
        return changed_files

    def create_local_branch(self, name: str) -> bool:
        remote_branch_ref = f"refs/remotes/origin/{name}"
        if f"refs/heads/{name}" in self.published.references:
            return False
        if remote_branch_ref in self.published.references:
            self.published.create_branch(name, self.published.lookup_reference(remote_branch_ref).peel(Commit))
        else:
            self.published.create_branch(name, self.published.revparse_single("HEAD").peel(Commit))
        return True

    def delete_local_branch(self, name: str) -> None:
        self.published.branches.delete(name) if name in self.published.branches else None

    def delete_remote_branch(self, name: str) -> None:
        self.published.remotes["origin"].push(
            [f":refs/heads/{name}"],
            callbacks=RemoteCallbacks(UserPass(settings.GITHUB_USERNAME, settings.GITHUB_TOKEN)),
        )

    def plan_publication(self, paths: list[Path]) -> PublicationPlan:
        open_pull_requests = self.pull_requests.list_open()
        project_pull_request_paths: set[Path] = set()
        if len(paths) == 1:
            project_pull_request = open_pull_requests.get(utils.get_project_head(paths[0]))
            if project_pull_request:
                self.published.remotes["origin"].fetch(prune=True)
                base_commit = GitManager.get_remote_commit_id(
                    self.published, project_pull_request.base.ref
                )
                head_commit = GitManager.get_remote_commit_id(
                    self.published, project_pull_request.head.ref
                )
                project_pull_request_paths = GitManager.get_changed_paths(
                    self.published,
                    base_commit,
                    head_commit,
                )
        return build_publication_plan(paths, open_pull_requests, project_pull_request_paths)

    def publish_files(self, paths: list[Path]) -> str:
        plan = self.plan_publication(paths)
        message = utils.get_pr_commit_message(plan.target_branch)
        pr_title = utils.get_pr_title(plan.target_branch)
        pr_body = utils.get_pr_body(self.user)
        try:
            branch_updated = self._process_branch_changes(plan.target_branch, paths, message)
            if not branch_updated:
                return plan.target_pull_request.html_url if plan.target_pull_request else ""

            for pull_request in plan.pull_requests_to_close:
                self.pull_requests.close(pull_request)
                self.delete_remote_branch(pull_request.head.ref)

            pull_request = plan.target_pull_request or self.pull_requests.create(
                title=pr_title,
                body=pr_body,
                head=f"{self.repo_owner}:{plan.target_branch}",
            )
            return pull_request.html_url
        finally:
            self._cleanup(plan.target_branch)

    def has_changes(self, branch_name: str, path: Path) -> bool:
        unpublished_commit: bytes = GitManager.get_latest_commit(self.unpublished, path)
        published_commit: bytes = GitManager.get_latest_commit(self.published, path, branch_name)
        return unpublished_commit != published_commit

    def _cleanup(self, branch: str) -> bool:
        self.checkout(force=True)
        if not self._is_branch_protected(branch):
            self.delete_local_branch(branch)
            return True
        return False

    def _process_branch_changes(self, branch: str, paths: list[Path], message: str) -> bool:
        if not paths:
            return False
        self.checkout(branch)
        changed_files = self.copy_files(paths)
        if changed_files and GitManager.commit(self.published, self.author, self.committer, message, changed_files):
            GitManager.push(self.published, branch=branch)
            return True
        return False

    def _is_branch_protected(self, name: str) -> bool:
        return name in self._protected_branches

    def get_branch(self, name: str) -> Repository:
        return getattr(self, name) if name in self._protected_branches else None

    @staticmethod
    def is_branch_protected(name: str) -> bool:
        return name in GitManager._protected_branches

    @staticmethod
    def add(repo: Repository, file_paths: list[Path] | None = None) -> bool:
        paths: list[Path] = file_paths or []
        if not paths:
            return False
        for path in paths:
            repo.index.add(path)
        repo.index.write()
        return True

    @staticmethod
    def get_filenames_from_diff(commit_id_1: str, commit_id_2: str, branch: Repository) -> list[Path]:
        diff = branch.diff(commit_id_1, commit_id_2)
        if diff.stats.files_changed == 0:
            return []
        return [
            Path(branch.path).parent / Path(patch.delta.new_file.path)
            if patch.delta.status != GIT_DELTA_DELETED
            else Path(branch.path).parent / patch.delta.old_file.path
            for patch in diff
        ]

    @staticmethod
    def get_changed_paths(repo: Repository, base_commit: str, head_commit: str) -> set[Path]:
        return {
            Path(patch.delta.old_file.path if patch.delta.status == GIT_DELTA_DELETED else patch.delta.new_file.path)
            for patch in repo.diff(base_commit, head_commit)
        }

    @staticmethod
    def get_remote_commit_id(repo: Repository, branch: str) -> str:
        reference_name = f"refs/remotes/origin/{branch}"
        try:
            return str(repo.lookup_reference(reference_name).peel(Commit).id)
        except (GitError, KeyError) as exc:
            raise GitError(
                f"Remote branch origin/{branch} is unavailable after fetch."
            ) from exc

    @staticmethod
    def separate_existing_files(paths: list[Path]) -> tuple[list[Path], list[Path]]:
        if not paths:
            return [], []

        existing_files = []
        non_existing_files = []
        for path in paths:
            if path.exists():
                existing_files.append(path)
            else:
                non_existing_files.append(path)
        return existing_files, non_existing_files

    @staticmethod
    def remove(repo: Repository, file_paths: list[Path] | None = None) -> bool:
        paths: list[Path] = file_paths or []
        if not paths:
            return False
        for path in paths:
            repo.index.remove(path)
        repo.index.write()
        return True

    @staticmethod
    def read_file(repo: Repository, file_path: Path, branch="unpublished") -> bytes | None:
        branch = repo.branches.get(branch)
        if not branch:
            return None
        try:
            data = branch.peel().tree[file_path].data
        except KeyError:
            return None
        return data

    @staticmethod
    def write_file(dest_path: Path, data: bytes) -> None:
        if not data:
            return None
        dest_path.parent.mkdir(parents=True, exist_ok=True)
        with open(dest_path, "wb") as f:
            f.write(data)

    @staticmethod
    def commit(
        repo: Repository, author: Signature, committer: Signature, message: str, paths: list[Path] = None
    ) -> Oid | Literal[False]:
        if not paths:
            return False
        # Build this commit from HEAD plus the selected staged entries. The real
        # index keeps unrelated staging, including staged deletions, untouched.
        parent = repo.head.peel(Commit)
        selected = Index()
        selected.read_tree(parent.tree)
        for path in paths:
            name = str(path)
            try:
                entry = repo.index[name]
            except KeyError:
                try:
                    selected.remove(name)
                except KeyError:
                    pass
            else:
                selected.add(entry)
        tree = selected.write_tree(repo)
        if tree == parent.tree.id:
            return False
        return repo.create_commit("HEAD", author, committer, message, tree, [parent.id])

    @staticmethod
    def push(repo, remote_name="origin", branch="unpublished", force=True):
        remote = repo.remotes[remote_name]
        callbacks = RemoteCallbacks(UserPass(settings.GITHUB_USERNAME, settings.GITHUB_TOKEN))
        if not force:
            def check_update(refname, message):
                if message:
                    raise GitError(f"Push rejected for {refname}: {message}")
            callbacks.push_update_reference = check_update
        remote.push(
            [("+" if force else "") + "refs/heads/%s:refs/heads/%s" % (branch, branch)],
            callbacks=callbacks,
        )

    @staticmethod
    def get_latest_commit(repo: Repository, path: Path, branch_name: str = "unpublished") -> bytes | None:
        branch = repo.branches.get(branch_name)
        if not branch:
            return None
        last_commit = branch.peel()
        try:
            data = last_commit.tree[path].data
        except KeyError:
            return None
        return data

    @staticmethod
    def has_status_changed(repo: Repository, paths: list[Path] = None) -> bool:
        if paths:
            for path in paths:
                try:
                    if repo.status_file(str(path)) in GitManager._git_status:
                        return True
                except KeyError:
                    return False
        return False
