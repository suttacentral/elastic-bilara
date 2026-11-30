global.localStorage = {
    getItem: jest.fn(),
    setItem: jest.fn(),
    removeItem: jest.fn(),
    clear: jest.fn()
};

global.requestWithTokenRetry = jest.fn();

global.document.querySelector = jest.fn();

window.DOMPurify = require('dompurify');
if (typeof global.CSS?.escape !== 'function') {
    global.CSS = {
        ...(global.CSS || {}),
        escape: value => String(value).replace(/([^\w-])/g, '\\$1'),
    };
}

// Use the page's shared helpers in tests that load a single editor controller.
Object.assign(global, new Function(
    require('fs').readFileSync(require('path').join(__dirname, 'frontend/static/js/segment-permissions.js'), 'utf8') +
    '\n' + require('fs').readFileSync(require('path').join(__dirname, 'frontend/static/js/reading-preview.js'), 'utf8') +
    '\nreturn { isCommentReadOnly, assertCommentSegmentsEditable, extractVerseUids, countVerseMetrics, buildReadingPreviewHtml, updateReadingPreviewSegment, syncReadingPreviewActiveUid, isReadingPreviewOverlayLayout };'
)());
