BILARA_DATA_REPO=https://github.com/ihongda/bilara-data.git

for branch in published unpublished
do
  dir="./backend/checkouts/$branch"

  if [ -d "$dir/.git" ]; then
    echo "Repository exists in $dir, pulling latest changes..."
    git -C "$dir" pull

  else
    echo "No repository in $dir, cloning..."
    git clone -b "$branch" "$BILARA_DATA_REPO" "$dir"
  fi

  if [ "$branch" = "unpublished" ]; then
    git -C "$dir" config --replace-all remote.origin.fetch "+refs/heads/unpublished:refs/remotes/origin/unpublished"
    git -C "$dir" config --add remote.origin.fetch "+refs/heads/published:refs/remotes/origin/published"
  fi
done