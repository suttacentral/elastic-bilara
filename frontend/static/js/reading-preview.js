const READING_INLINE_ALLOWED_TAGS = [
    'a', 'abbr', 'b', 'br', 'cite', 'code', 'del', 'em', 'i', 'ins',
    'kbd', 'mark', 'q', 's', 'samp', 'small', 'span', 'strong', 'sub',
    'sup', 'time', 'u', 'var',
];

const READING_INLINE_ALLOWED_ATTR = ['datetime', 'dir', 'href', 'id', 'lang', 'rel', 'target', 'title'];
const READING_ANCHOR_PREFIX = 'reading-preview-anchor-';
const SUTTA_CENTRAL_ORIGIN = 'https://suttacentral.net';
const SUTTA_PATH_RE = /^\/(?!(?:admin|api|static|translation|publications|publication-documents|notifications|tags|dictionary|git_status_panel|index)(?:[/.#]|$))[a-z][a-z0-9._-]*(?:\/[a-z0-9][a-z0-9._-]*)*(?:#[a-z0-9._:-]+)?$/i;
const READING_ALLOWED_URI_REGEXP = new RegExp(`^(?:https?:|#)|${SUTTA_PATH_RE.source}`, 'i');

const READING_ALLOWED_TAGS = [
    'article', 'section', 'header', 'footer', 'main',
    'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
    'p', 'blockquote', 'ul', 'ol', 'li', 'dl', 'dt', 'dd',
    'div', 'hr',
    ...READING_INLINE_ALLOWED_TAGS,
];

const READING_ALLOWED_ATTR = [
    'class', 'id',
    ...READING_INLINE_ALLOWED_ATTR,
    'data-uid', 'data-counter', 'data-untranslated',
    'role', 'tabindex',
];

const CJK_LANG_CODES = new Set(['zh', 'lzh', 'jpn', 'ja', 'ko']);
// Count letters and letter numbers (e.g. 〇) in these scripts. They also share punctuation.
const CJK_CHAR_RE = /(?=[\p{L}\p{Nl}])[\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}\p{scx=Hangul}]/gu;

function escapeReadingText(text) {
    return String(text ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function scopeReadingAnchor(rawId) {
    const trimmed = String(rawId ?? '').trim();
    if (!trimmed) return '';
    return trimmed.startsWith(READING_ANCHOR_PREFIX)
        ? trimmed
        : READING_ANCHOR_PREFIX + trimmed;
}

function dedupeBilingualSegmentIds(rootEl) {
    if (!rootEl) return;
    const segments = rootEl.classList?.contains('reading-seg--bilingual')
        ? [rootEl]
        : rootEl.querySelectorAll('.reading-seg--bilingual');
    for (const seg of segments) {
        const transEl = seg.querySelector('.reading-seg__trans');
        const sourceEl = seg.querySelector('.reading-seg__root');
        if (!transEl || !sourceEl) continue;
        const transIds = new Set(
            Array.from(transEl.querySelectorAll('[id]'), node => node.getAttribute('id')).filter(Boolean),
        );
        if (transIds.size === 0) continue;
        for (const node of sourceEl.querySelectorAll('[id]')) {
            if (transIds.has(node.getAttribute('id'))) {
                node.removeAttribute('id');
            }
        }
    }
}

function normalizeReadingLinks(sanitizedHtml) {
    if (!sanitizedHtml || typeof document === 'undefined' || (!sanitizedHtml.includes('<a') && !sanitizedHtml.includes('id='))) {
        return sanitizedHtml;
    }

    const template = document.createElement('template');
    template.innerHTML = sanitizedHtml;
    for (const target of template.content.querySelectorAll('[id]')) {
        const scopedId = scopeReadingAnchor(target.getAttribute('id'));
        if (scopedId) {
            target.setAttribute('id', scopedId);
        } else {
            target.removeAttribute('id');
        }
    }
    for (const link of template.content.querySelectorAll('a')) {
        const href = link.getAttribute('href');
        const trimmed = href !== null ? href.trim() : '';
        if (trimmed && SUTTA_PATH_RE.test(trimmed)) {
            link.setAttribute('href', SUTTA_CENTRAL_ORIGIN + trimmed);
            link.setAttribute('target', '_blank');
            link.setAttribute('rel', 'noopener noreferrer');
        } else if (trimmed && /^https?:/i.test(trimmed)) {
            link.setAttribute('target', '_blank');
            link.setAttribute('rel', 'noopener noreferrer');
        } else if (trimmed.startsWith('#') && trimmed.length > 1) {
            link.setAttribute('href', '#' + scopeReadingAnchor(trimmed.slice(1)));
            link.removeAttribute('target');
            link.removeAttribute('rel');
        } else {
            link.removeAttribute('target');
            link.removeAttribute('rel');
        }
    }
    dedupeBilingualSegmentIds(template.content);
    return template.innerHTML;
}

function sanitizeReadingInlineHtml(rawText) {
    if (!window.DOMPurify || typeof window.DOMPurify.sanitize !== 'function') {
        throw new Error('DOMPurify is required for reading preview');
    }

    const sanitized = window.DOMPurify.sanitize(String(rawText ?? ''), {
        ALLOWED_TAGS: READING_INLINE_ALLOWED_TAGS,
        ALLOWED_ATTR: READING_INLINE_ALLOWED_ATTR,
        ADD_URI_SAFE_ATTR: ['datetime', 'dir', 'id', 'lang', 'rel', 'target'],
        ALLOWED_URI_REGEXP: READING_ALLOWED_URI_REGEXP,
        ALLOW_ARIA_ATTR: false,
        ALLOW_DATA_ATTR: false,
    });
    return normalizeReadingLinks(sanitized);
}

function renderReadingSegmentContent(text) {
    const value = String(text ?? '');
    if (!value.includes('<')) {
        return escapeReadingText(value);
    }
    return sanitizeReadingInlineHtml(value);
}

function sanitizeReadingHtml(rawHtml) {
    if (!window.DOMPurify || typeof window.DOMPurify.sanitize !== 'function') {
        throw new Error('DOMPurify is required for reading preview');
    }

    const sanitized = window.DOMPurify.sanitize(String(rawHtml ?? ''), {
        ALLOWED_TAGS: READING_ALLOWED_TAGS,
        ALLOWED_ATTR: READING_ALLOWED_ATTR,
        // Bilara UIDs contain colons (e.g. sn1.1:1.1) and metadata attrs must bypass URI checks when ALLOW_DATA_ATTR is false.
        ADD_URI_SAFE_ATTR: ['data-uid', 'data-counter', 'data-untranslated', 'datetime', 'dir', 'id', 'lang', 'rel', 'role', 'tabindex', 'target'],
        ALLOWED_URI_REGEXP: READING_ALLOWED_URI_REGEXP,
        ALLOW_ARIA_ATTR: false,
        ALLOW_DATA_ATTR: false,
    });
    return normalizeReadingLinks(sanitized);
}

function assembleReadingLayout(uids, htmlData, renderSegment, { joiner = '\n' } = {}) {
    return uids.map(uid => {
        const markup = htmlData?.[uid];
        const layout = typeof markup === 'string' && markup.trim() ? markup : '<p>{}</p>';
        const segment = renderSegment(uid);
        return layout.includes('{}') ? layout.replace('{}', () => segment) : layout + segment;
    }).join(joiner);
}

function getReadingLangCode(muid) {
    return typeof muid === 'string' ? (muid.split('-')[1] || '').toLowerCase() : '';
}

function _stripInlineHtmlForBoundary(text) {
    const str = String(text ?? '');
    if (!str.includes('<')) return str;
    return str.replace(/<!--[\s\S]*?-->|<\/?[a-z][^>]*>/gi, '');
}

function _isThaiSentenceEnd({ sourceText, targetText, targetLang, mode }) {
    if (targetLang !== 'th' || mode !== 'translation') return false;
    if (typeof targetText !== 'string' || !targetText.trim()) return false;

    const tgtPlain = _stripInlineHtmlForBoundary(targetText);
    // Skip if translator already entered >= 2 trailing spaces or explicit sentence punctuation.
    if (/[ \u00A0]{2,}$/.test(tgtPlain)) return false;
    if (/[.?!。！？]["”’'»)\]]*$/u.test(tgtPlain.trim())) return false;

    const srcTrimmed = _stripInlineHtmlForBoundary(sourceText).trim();
    return (
        srcTrimmed.length >= 2 &&
        /[.?!]["”’'»)\]]*$/u.test(srcTrimmed) &&
        !/(?:\.\.\.|…)["”’'»)\]]*$/u.test(srcTrimmed)
    );
}

function extractVerseUids(uids, htmlData) {
    const verseUids = new Set();
    if (!Array.isArray(uids) || !htmlData) return verseUids;

    const layout = document.createElement('template');
    layout.innerHTML = assembleReadingLayout(uids, htmlData,
        uid => `<span data-verse-segment="${escapeReadingText(uid)}"></span>`);
    for (const marker of layout.content.querySelectorAll('span[data-verse-segment]')) {
        if (marker.parentElement?.closest('.verse-line, blockquote.gatha, blockquote.uddanagatha')) {
            verseUids.add(marker.dataset.verseSegment);
        }
    }
    return verseUids;
}

function _estimateEnglishWordSyllables(word) {
    const cleaned = word.toLowerCase().replace(/[^a-zāīūṅñṭḍṇḷṃàáâäèéêëìíîïòóôöùúûü]/g, '');
    if (!cleaned) return 0;
    if (cleaned.length <= 3) return 1;
    let stem = cleaned.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/i, '');
    stem = stem.replace(/^y/, '');
    const groups = stem.match(/[aeiouyāīūàáâäèéêëìíîïòóôöùúûü]{1,2}/gi);
    return Math.max(1, groups ? groups.length : 1);
}

function _extractMetricsPlainText(text) {
    if (!text.includes('<')) return text;
    const template = document.createElement('template');
    template.innerHTML = text;
    const blocks = template.content.querySelectorAll('br,hr,p,div,li,dt,dd,tr,blockquote,h1,h2,h3,h4,h5,h6,article,section,header,footer,main');
    for (const block of blocks) {
        block.before('\n');
        block.after('\n');
    }
    return window.DOMPurify.sanitize(template.content, {
        ALLOWED_TAGS: READING_INLINE_ALLOWED_TAGS,
        ALLOWED_ATTR: [],
        RETURN_DOM_FRAGMENT: true,
    }).textContent;
}

function countVerseMetrics(text, muid) {
    if (typeof text !== 'string' || !text.trim()) {
        return null;
    }

    const langCode = typeof muid === 'string' ? (muid.split('-')[1] || '').toLowerCase() : '';
    const plainText = _extractMetricsPlainText(text);

    if (CJK_LANG_CODES.has(langCode) || plainText.search(CJK_CHAR_RE) !== -1) {
        const parts = plainText.normalize('NFC')
            .split(/[，。、；：！？,.;:!?…—\n]+/)
            .map(part => part.match(CJK_CHAR_RE)?.length ?? 0)
            .filter(n => n > 0);
        if (parts.length === 0) return null;
        const count = parts.reduce((sum, length) => sum + length, 0);
        const detail = parts.length > 1 ? `${count} 字（${parts.join(' + ')}）` : `${count} 字`;
        return { unit: 'cjk', count, label: `${count} 字`, detail };
    }

    const plain = plainText.trim();
    if (!plain) return null;

    const words = plain.split(/\s+/).filter(token => /[\p{L}\p{N}]/u.test(token));
    if (words.length === 0) return null;

    if (langCode === 'pli') {
        const syllables = (plain.match(/[aāiīuūeo]/gi) || []).length;
        if (syllables === 0) return null;
        return {
            unit: 'pli',
            count: syllables,
            words: words.length,
            label: `${syllables} syl`,
            detail: `${syllables} syllables · ${words.length} words`,
        };
    }

    if (langCode === 'en') {
        let syllables = 0;
        for (const word of words) {
            syllables += _estimateEnglishWordSyllables(word);
        }
        if (syllables > 0) {
            return {
                unit: 'en',
                count: syllables,
                words: words.length,
                label: `${words.length}w · ${syllables} syl`,
                detail: `${words.length} words · ~${syllables} syllables`,
            };
        }
    }

    return {
        unit: 'words',
        count: words.length,
        words: words.length,
        label: `${words.length}w`,
        detail: words.length === 1 ? '1 word' : `${words.length} words`,
    };
}

function buildSegmentInnerHtml({ uid, targetText, sourceText, mode = 'translation', isActive = false, targetLang = '' }) {
    const hasTarget = typeof targetText === 'string' && targetText.trim() !== '';
    const escapedUid = escapeReadingText(uid);
    const renderedTarget = hasTarget ? renderReadingSegmentContent(targetText) : '';
    const renderedSource = renderReadingSegmentContent(sourceText || '');
    const activeClass = isActive ? ' reading-seg--active' : '';

    if (mode === 'bilingual') {
        const untranslatedClass = hasTarget ? '' : ' reading-seg--untranslated';
        const untranslatedAttr = hasTarget ? '' : ' data-untranslated="true"';
        return `<span class="reading-seg reading-seg--bilingual${untranslatedClass}${activeClass}" data-uid="${escapedUid}"${untranslatedAttr} tabindex="0"><span class="reading-seg__root">${renderedSource}</span><span class="reading-seg__trans">${hasTarget ? renderedTarget : '—'}</span></span>`;
    }

    if (hasTarget) {
        const thaiSentenceEndClass = _isThaiSentenceEnd({ sourceText, targetText, targetLang, mode })
            ? ' reading-seg--th-sentence-end'
            : '';
        return `<span class="reading-seg${activeClass}${thaiSentenceEndClass}" data-uid="${escapedUid}" tabindex="0">${renderedTarget}</span>`;
    }

    return `<span class="reading-seg reading-seg--untranslated${activeClass}" data-uid="${escapedUid}" data-untranslated="true" tabindex="0">${renderedSource || escapedUid}</span>`;
}

function buildReadingPreviewHtml({
    uids,
    htmlData,
    targetData,
    sourceData,
    mode = 'translation',
    activeUid = '',
    targetMuid = '',
}) {
    if (!Array.isArray(uids) || uids.length === 0) {
        return '';
    }

    const targetLang = getReadingLangCode(targetMuid);
    const layout = assembleReadingLayout(uids, htmlData, uid => buildSegmentInnerHtml({
        uid,
        targetText: targetData?.[uid],
        sourceText: sourceData?.[uid],
        mode,
        isActive: uid === activeUid,
        targetLang,
    }), { joiner: targetLang === 'th' ? '' : '\n' });
    return sanitizeReadingHtml(layout);
}

function findReadingSegmentElement(container, uid) {
    if (!container || !uid) return null;
    return container.querySelector(`.reading-seg[data-uid="${CSS.escape(uid)}"]`);
}

function updateReadingPreviewSegment(container, { uid, targetText, sourceText, mode = 'translation', targetMuid = '' }) {
    const el = findReadingSegmentElement(container, uid);
    if (!el) return false;

    const hasTarget = typeof targetText === 'string' && targetText.trim() !== '';
    const targetLang = getReadingLangCode(targetMuid);

    if (mode === 'bilingual') {
        const rootEl = el.querySelector('.reading-seg__root');
        const transEl = el.querySelector('.reading-seg__trans');
        if (!rootEl || !transEl) return false;
        rootEl.innerHTML = renderReadingSegmentContent(sourceText || '');
        transEl.innerHTML = hasTarget ? renderReadingSegmentContent(targetText) : '—';
        dedupeBilingualSegmentIds(el);
    } else {
        if (el.querySelector('.reading-seg__trans')) return false;
        el.innerHTML = hasTarget
            ? renderReadingSegmentContent(targetText)
            : (sourceText ? renderReadingSegmentContent(sourceText) : escapeReadingText(uid));
    }

    el.classList.toggle(
        'reading-seg--th-sentence-end',
        _isThaiSentenceEnd({ sourceText, targetText, targetLang, mode }),
    );
    el.classList.toggle('reading-seg--untranslated', !hasTarget);
    if (hasTarget) {
        el.removeAttribute('data-untranslated');
    } else {
        el.setAttribute('data-untranslated', 'true');
    }

    return true;
}

function syncReadingPreviewActiveUid(container, activeUid, { scrollIntoView = false } = {}) {
    if (!container) return;

    const currentActive = container.querySelectorAll('.reading-seg--active');
    currentActive.forEach(node => {
        if (node.getAttribute('data-uid') !== activeUid) {
            node.classList.remove('reading-seg--active');
        }
    });

    if (!activeUid) return;
    const targetEl = findReadingSegmentElement(container, activeUid);
    if (!targetEl) return;

    targetEl.classList.add('reading-seg--active');
    if (scrollIntoView && typeof targetEl.scrollIntoView === 'function') {
        targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
}

const READING_PREVIEW_OVERLAY_QUERY = '(max-width: 1024px)';

function isReadingPreviewOverlayLayout() {
    if (typeof window === 'undefined') return false;
    if (typeof window.matchMedia === 'function') {
        return window.matchMedia(READING_PREVIEW_OVERLAY_QUERY).matches;
    }
    return window.innerWidth <= 1024;
}
