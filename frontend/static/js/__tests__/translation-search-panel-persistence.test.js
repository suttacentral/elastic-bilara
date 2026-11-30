const fs = require('fs');
const path = require('path');

const translationJs = fs.readFileSync(
    path.join(__dirname, '../translation.js'),
    'utf8',
);

const translationHtml = fs.readFileSync(
    path.join(__dirname, '../../../translation.html'),
    'utf8',
);

const projectHeaderJs = fs.readFileSync(
    path.join(__dirname, '../elements/translation/sc-bilara-translation-project-header.js'),
    'utf8',
);

const pageDoc = new DOMParser().parseFromString(translationHtml, 'text/html');
const containerEl = pageDoc.querySelector('.project-container');
const headerNavMatch = projectHeaderJs.match(/class="project-header__nav-list"\s+x-data="([^"]+)"/);

function decodeHtmlAttr(raw) {
    const textarea = document.createElement('textarea');
    textarea.innerHTML = raw;
    return textarea.value;
}

function createPanelHarness(initialWidth = 1024) {
    const storage = new Map();
    jest.spyOn(Storage.prototype, 'getItem').mockImplementation(key => (storage.has(key) ? storage.get(key) : null));
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation((key, value) => {
        storage.set(key, String(value));
    });
    jest.spyOn(Storage.prototype, 'removeItem').mockImplementation(key => {
        storage.delete(key);
    });
    jest.spyOn(Storage.prototype, 'clear').mockImplementation(() => {
        storage.clear();
    });

    Object.defineProperty(window, 'innerWidth', { configurable: true, value: initialWidth });

    const container = new Function(`
        ${translationJs}
        return (${containerEl.getAttribute('x-data')});
    `)();
    container.$nextTick = cb => cb();

    const header = new Function(`return (${decodeHtmlAttr(headerNavMatch[1])});`)();

    const syncListener = e => {
        header.activeDetailPanel = (e.detail && e.detail.panel) || 'none';
    };
    const requestListener = () => {
        container.broadcastDetailPanelState();
    };
    window.addEventListener('detail-panel-state', syncListener);
    window.addEventListener('request-detail-panel-state', requestListener);

    return {
        storage,
        container,
        header,
        cleanup() {
            window.removeEventListener('detail-panel-state', syncListener);
            window.removeEventListener('request-detail-panel-state', requestListener);
            jest.restoreAllMocks();
        },
    };
}

describe('translation search panel persistence and unified active panel state', () => {
    let origInnerWidth;

    beforeEach(() => {
        origInnerWidth = window.innerWidth;
    });

    afterEach(() => {
        Object.defineProperty(window, 'innerWidth', { configurable: true, value: origInnerWidth });
    });

    test('translation page stores explicit search panel toggles and syncs header controls', () => {
        const { storage, container, header, cleanup } = createPanelHarness(1024);
        try {
            container.init();
            header.init();
            expect(container.activeDetailPanel).toBe('none');
            expect(header.activeDetailPanel).toBe('none');

            container.toggleSearchPanel();
            expect(container.searchPanelVisible).toBe(true);
            expect(header.activeDetailPanel).toBe('search');
            expect(storage.get('bilara:translation:search-panel-visible')).toBe('true');

            container.toggleSearchPanel();
            expect(container.searchPanelVisible).toBe(false);
            expect(header.activeDetailPanel).toBe('none');
            expect(storage.get('bilara:translation:search-panel-visible')).toBe('false');
        } finally {
            cleanup();
        }
    });

    test('temporary search panel opens and preview toggles do not overwrite the saved search preference', () => {
        const { storage, container, header, cleanup } = createPanelHarness(1024);
        try {
            storage.set('bilara:translation:search-panel-visible', 'false');
            container.init();
            header.init();

            container.showSearchPanelTemporarily();
            expect(container.activeDetailPanel).toBe('search');
            expect(header.activeDetailPanel).toBe('search');
            expect(storage.get('bilara:translation:search-panel-visible')).toBe('false');

            container.toggleReadingPreview();
            expect(container.activeDetailPanel).toBe('preview');
            expect(header.activeDetailPanel).toBe('preview');
            expect(storage.get('bilara:translation:search-panel-visible')).toBe('false');
        } finally {
            cleanup();
        }
    });

    test('resizing to >= 1280px without saved preference preserves open preview and keeps header button synced', () => {
        const { storage, container, header, cleanup } = createPanelHarness(1024);
        try {
            container.init();
            header.init();
            expect(container.activeDetailPanel).toBe('none');

            // User opens reading preview at narrower width with no saved search preference
            container.toggleReadingPreview(true);
            expect(container.activeDetailPanel).toBe('preview');
            expect(header.activeDetailPanel).toBe('preview');

            // Resizing to >= 1280px must NOT set searchPanelVisible or flip header button to Hide Search
            Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1440 });
            container.handleWindowResize();
            expect(container.activeDetailPanel).toBe('preview');
            expect(container.searchPanelVisible).toBe(false);
            expect(container.readingPreviewVisible).toBe(true);
            expect(header.activeDetailPanel).toBe('preview');

            // First click on Search immediately switches from preview to search and persists preference
            container.toggleSearchPanel();
            expect(container.activeDetailPanel).toBe('search');
            expect(container.searchPanelVisible).toBe(true);
            expect(container.readingPreviewVisible).toBe(false);
            expect(header.activeDetailPanel).toBe('search');
            expect(storage.get('bilara:translation:search-panel-visible')).toBe('true');
        } finally {
            cleanup();
        }
    });

    test('resizing to >= 1280px without saved preference auto-opens search when no panel is active', () => {
        const { container, header, cleanup } = createPanelHarness(1024);
        try {
            container.init();
            header.init();
            expect(container.activeDetailPanel).toBe('none');

            Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1440 });
            container.handleWindowResize();
            expect(container.activeDetailPanel).toBe('search');
            expect(header.activeDetailPanel).toBe('search');
        } finally {
            cleanup();
        }
    });

    test('header derives both buttons from detail-panel-state without separate resize/storage state', () => {
        expect(projectHeaderJs).toContain('@detail-panel-state.window');
        expect(projectHeaderJs).toContain('request-detail-panel-state');
        expect(projectHeaderJs).not.toContain('@resize.window');
        expect(projectHeaderJs).not.toContain('togglePanelVisible');
        expect(translationHtml).toContain('@resize.window="handleWindowResize()"');
        expect(translationHtml).toContain('@request-detail-panel-state.window="broadcastDetailPanelState()"');
    });

    test('header message alert style stays centered and fills available space', () => {
        expect(projectHeaderJs).toContain('flex: 1 1 auto;');
        expect(projectHeaderJs).toContain('.project-header__message--show');
        expect(projectHeaderJs).toContain('justify-content: center;');
        expect(projectHeaderJs).toContain('color: var(--color-text-on-strong);');
        expect(projectHeaderJs).toContain('flex: 0 1 360px;');
    });
});
