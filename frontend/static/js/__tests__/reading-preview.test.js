const fs = require('fs');
const path = require('path');

const readingPreviewJsContent = fs.readFileSync(
    path.resolve(__dirname, '../reading-preview.js'),
    'utf8',
);
const utilsJsContent = fs.readFileSync(
    path.resolve(__dirname, '../utils.js'),
    'utf8',
);
const translationJsContent = fs.readFileSync(
    path.resolve(__dirname, '../translation.js'),
    'utf8',
);
const searchJsContent = fs.readFileSync(
    path.resolve(__dirname, '../search.js'),
    'utf8',
);
const translationHtmlContent = fs.readFileSync(
    path.resolve(__dirname, '../../../translation.html'),
    'utf8',
);
const projectHeaderContent = fs.readFileSync(
    path.resolve(__dirname, '../elements/translation/sc-bilara-translation-project-header.js'),
    'utf8',
);
const translationCssContent = fs.readFileSync(
    path.resolve(__dirname, '../../css/pages/translation.css'),
    'utf8',
);

window.DOMPurify = require('dompurify');
Object.assign(global, new Function(`
    ${readingPreviewJsContent}
    ${utilsJsContent}
    ${translationJsContent}
    ${searchJsContent}
    return {
        BadgeStatus,
        extractVerseUids,
        countVerseMetrics,
        sanitizeReadingInlineHtml,
        renderReadingSegmentContent,
        sanitizeReadingHtml,
        buildReadingPreviewHtml,
        updateReadingPreviewSegment,
        syncReadingPreviewActiveUid,
        isReadingPreviewOverlayLayout,
        fetchTranslation,
        search,
    };
`)());

describe('reading-preview core module', () => {
    beforeEach(() => {
        document.body.innerHTML = '';
        localStorage.clear();
        jest.restoreAllMocks();
    });

    test('extractVerseUids detects verse-line and multi-segment gatha/uddanagatha blockquotes only', () => {
        const uids = [
            'sn1.1:0.1',
            'sn1.1:1.1',
            'sn1.1:1.2',
            'sn1.1:2.1',
            'sn1.1:2.2',
            'sn1.1:2.3',
            'sn1.1:3.1',
            'sn1.1:4.1',
            'sn1.1:4.2',
        ];
        const htmlData = {
            'sn1.1:0.1': "<article id='sn1.1'><h1 class='sutta-title'>{}</h1>",
            'sn1.1:1.1': '<p>{}',
            'sn1.1:1.2': '{}</p>',
            'sn1.1:2.1': "<blockquote class='gatha'><p><span class='verse-line'>{}</span>",
            'sn1.1:2.2': '<span class="verse-line">{}</span>',
            'sn1.1:2.3': '{}',
            'sn1.1:3.1': '{}</blockquote><p>{}</p>',
            'sn1.1:4.1': '<blockquote><p>{}',
            'sn1.1:4.2': '{}</p></blockquote>',
        };

        const verseUids = extractVerseUids(uids, htmlData);
        expect(Array.from(verseUids)).toEqual([
            'sn1.1:2.1',
            'sn1.1:2.2',
            'sn1.1:2.3',
            'sn1.1:3.1',
        ]);
    });

    test('extractVerseUids recognizes uddanagatha and safely handles missing htmlData', () => {
        expect(extractVerseUids(['a:1'], null).size).toBe(0);
        const verseUids = extractVerseUids(['u:1', 'u:2'], {
            'u:1': "<blockquote class='uddanagatha'><p>{}",
            'u:2': '{}</p></blockquote>',
        });
        expect(verseUids.has('u:1')).toBe(true);
        expect(verseUids.has('u:2')).toBe(true);
    });

    test('verse membership follows parsed class tokens across segment boundaries', () => {
        const html = {
            a: '<blockquote title="2 > 1" class=gatha><p>{}',
            b: '{}</p></blockquote>',
            c: '<span class=verse-line>{}</span>',
            d: '<p class="not-verse-line">{}</p><!-- <blockquote class="gatha"> -->',
            e: '<p>{}</p>',
        };
        expect([...extractVerseUids(Object.keys(html), html)]).toEqual(['a', 'b', 'c']);
    });

    test('countVerseMetrics computes CJK characters without punctuation and reports clause breakdown', () => {
        const fiveChar = countVerseMetrics('諸法意先導，意主意造作。', 'translation-zh-test');
        expect(fiveChar).toEqual({
            unit: 'cjk',
            count: 10,
            label: '10 字',
            detail: '10 字（5 + 5）',
        });

        const sevenChar = countVerseMetrics('心為一切諸法本，', 'translation-zh-test');
        expect(sevenChar).toEqual({
            unit: 'cjk',
            count: 7,
            label: '7 字',
            detail: '7 字',
        });

        expect(countVerseMetrics('   ', 'translation-zh-test')).toBeNull();
    });

    test.each([
        ['𠮷祥如意', 'zh', 4, '4 字'],
        ['衆生・菩薩', 'jpn', 4, '4 字'],
        ['𠮷祥，如意。', 'lzh', 4, '4 字（2 + 2）'],
        ['𠮷\u{E0100}', 'en', 1, '1 字'],
        ['か\u3099・カー', 'ja', 3, '3 字'],
        ['한글，〇', 'ko', 3, '3 字（2 + 1）'],
    ])('counts Unicode verse characters in %s (%s)', (text, lang, count, detail) => {
        expect(countVerseMetrics(text, `translation-${lang}-test`)).toEqual({
            unit: 'cjk', count, label: `${count} 字`, detail,
        });
    });

    test('punctuation alone contributes no verse characters', () => {
        expect(countVerseMetrics('「・」！？', 'translation-jpn-test')).toBeNull();
    });

    test('countVerseMetrics counts Pali vowels and English words/syllables accurately', () => {
        const pali = countVerseMetrics('Manopubbaṅgamā dhammā,', 'root-pli-ms');
        expect(pali).toEqual({
            unit: 'pli',
            count: 8,
            words: 2,
            label: '8 syl',
            detail: '8 syllables · 2 words',
        });

        const english = countVerseMetrics('Mind is the forerunner of all things', 'translation-en-sujato');
        expect(english.unit).toBe('en');
        expect(english.words).toBe(7);
        expect(english.count).toBeGreaterThanOrEqual(9);
        expect(english.label).toMatch(/^7w · \d+ syl$/);
    });

    test('countVerseMetrics shows word count only for languages without a syllable counter', () => {
        const german = countVerseMetrics(
            'Läutert diese drei Wege zum Begehen von Taten ',
            'translation-de-sabbamitta',
        );
        expect(german).toEqual({
            unit: 'words',
            count: 8,
            words: 8,
            label: '8w',
            detail: '8 words',
        });

        const singleWord = countVerseMetrics('Friede', 'translation-de-sabbamitta');
        expect(singleWord).toEqual({
            unit: 'words',
            count: 1,
            words: 1,
            label: '1w',
            detail: '1 word',
        });

        const vietnamese = countVerseMetrics('Hãy giữ ba nghiệp tịnh, ', 'translation-vi-phantuananh');
        expect(vietnamese).toEqual({
            unit: 'words',
            count: 5,
            words: 5,
            label: '5w',
            detail: '5 words',
        });
    });

    test('countVerseMetrics preserves word continuity across inline tags while respecting line breaks', () => {
        const plainEn = countVerseMetrics('Buddha’s teaching', 'translation-en-sujato');
        expect(plainEn).toEqual({
            unit: 'en',
            count: 4,
            words: 2,
            label: '2w · 4 syl',
            detail: '2 words · ~4 syllables',
        });
        expect(countVerseMetrics('<em>Buddha</em>’s teaching', 'translation-en-sujato')).toEqual(plainEn);
        expect(
            countVerseMetrics('<a href="/sn1.1"><em>Buddha</em></a>’s <strong>teaching</strong>', 'translation-en-sujato'),
        ).toEqual(plainEn);

        expect(countVerseMetrics('<em>Mano</em>pubbaṅgamā dhammā,', 'root-pli-ms')).toEqual(
            countVerseMetrics('Manopubbaṅgamā dhammā,', 'root-pli-ms'),
        );
        expect(countVerseMetrics('<em>Buddha</em>s Lehre', 'translation-de-sabbamitta')).toEqual({
            unit: 'words',
            count: 2,
            words: 2,
            label: '2w',
            detail: '2 words',
        });

        expect(countVerseMetrics('First line<br>Second line', 'translation-en-sujato')?.words).toBe(4);
        expect(countVerseMetrics('First line<br/>Second line', 'translation-en-sujato')?.words).toBe(4);
        expect(countVerseMetrics('<em>First</em><br /><strong>Second</strong>', 'translation-en-sujato')?.words).toBe(2);
        expect(countVerseMetrics('<em>諸法</em>意先導<br>意主意造作', 'translation-zh-test')).toEqual({
            unit: 'cjk',
            count: 10,
            label: '10 字',
            detail: '10 字（5 + 5）',
        });

        expect(countVerseMetrics('<br>', 'translation-en-sujato')).toBeNull();
        expect(countVerseMetrics('<em> </em>', 'translation-en-sujato')).toBeNull();
    });

    test('verse metrics use visible HTML text and decode character references', () => {
        expect(countVerseMetrics('<abbr title="甲 > 乙">法</abbr>', 'translation-zh-test')?.count).toBe(1);
        expect(countVerseMetrics('<em>Mind&nbsp;matters</em>', 'translation-en-test'))
            .toEqual(countVerseMetrics('Mind matters', 'translation-en-test'));
    });

    test('buildReadingPreviewHtml assembles cross-segment Bilara HTML with untranslated fallback and $ safety', () => {
        const uids = ['sn1.1:0.3', 'sn1.1:1.1', 'sn1.1:1.2', 'sn1.1:2.1', 'sn1.1:2.2'];
        const htmlData = {
            'sn1.1:0.3': "<h1 class='sutta-title'>{}</h1>",
            'sn1.1:1.1': "<p><span class='evam'>{}</span>",
            'sn1.1:1.2': '{}</p>',
            'sn1.1:2.1': "<blockquote class='gatha'><p><span class='verse-line'>{}</span>",
            'sn1.1:2.2': "<span class='verse-line'>{}</span></p></blockquote>",
        };
        const sourceData = {
            'sn1.1:0.3': 'Oghataraṇasutta',
            'sn1.1:1.1': 'Evaṁ me sutaṁ—',
            'sn1.1:1.2': 'ekaṁ samayaṁ bhagavā.',
            'sn1.1:2.1': 'Kathaṁ nu tvaṁ, mārisa, oghamatarīti?',
            'sn1.1:2.2': 'Appatiṭṭhaṁ khvāhaṁ, āvuso, oghamatarin ti.',
        };
        const targetData = {
            'sn1.1:0.3': '渡瀑流经',
            'sn1.1:1.1': '如是我闻：',
            'sn1.1:1.2': '代价为 $& 和 $$100。',
            'sn1.1:2.1': '',
            'sn1.1:2.2': '未立亦不住，如是渡瀑流。',
        };

        const html = buildReadingPreviewHtml({
            uids,
            htmlData,
            targetData,
            sourceData,
            mode: 'translation',
            activeUid: 'sn1.1:1.1',
        });

        const wrapper = document.createElement('div');
        wrapper.innerHTML = html;

        expect(wrapper.querySelector('h1.sutta-title')?.textContent).toBe('渡瀑流经');
        expect(wrapper.querySelector('blockquote.gatha')).not.toBeNull();
        expect(wrapper.querySelectorAll('span.verse-line')).toHaveLength(2);

        const activeSeg = wrapper.querySelector('.reading-seg[data-uid="sn1.1:1.1"]');
        expect(activeSeg.classList.contains('reading-seg--active')).toBe(true);

        const dollarSeg = wrapper.querySelector('.reading-seg[data-uid="sn1.1:1.2"]');
        expect(dollarSeg.textContent).toBe('代价为 $& 和 $$100。');

        const untranslatedSeg = wrapper.querySelector('.reading-seg[data-uid="sn1.1:2.1"]');
        expect(untranslatedSeg.classList.contains('reading-seg--untranslated')).toBe(true);
        expect(untranslatedSeg.getAttribute('data-untranslated')).toBe('true');
        expect(untranslatedSeg.textContent).toBe('Kathaṁ nu tvaṁ, mārisa, oghamatarīti?');
    });

    test('buildReadingPreviewHtml and updateReadingPreviewSegment preserve Thai double spaces and mark sentence boundaries', () => {
        const uids = ['mn26:3.1', 'mn26:3.2', 'mn26:3.3', 'mn26:3.4', 'mn26:3.5'];
        const htmlData = {
            'mn26:3.1': '<p>{}',
            'mn26:3.2': '{}',
            'mn26:3.3': '{}',
            'mn26:3.4': '{}',
            'mn26:3.5': '{}</p>',
        };
        const sourceData = {
            'mn26:3.1': 'Evaṁ āmantesi:',
            'mn26:3.2': 'Pabbajituṁ.',
            'mn26:3.3': 'Ekassa?',
            'mn26:3.4': 'Dvīhi...',
            'mn26:3.5': 'Tiṭṭhati.',
        };
        const targetData = {
            'mn26:3.1': 'เมื่อพระองค์ตรัสว่า  พระองค์จึงตอบว่า ',
            'mn26:3.2': 'เพื่อพักกลางวันกันเถิด ',
            'mn26:3.3': 'มีผู้เดียวหรือ  ',
            'mn26:3.4': 'สองคน ',
            'mn26:3.5': 'สถิตอยู่. ',
        };

        const html = buildReadingPreviewHtml({
            uids,
            htmlData,
            targetData,
            sourceData,
            mode: 'translation',
            targetMuid: 'translation-th-dhiranandi',
        });

        // No extra newline joiner between adjacent segments for Thai.
        expect(html).not.toContain('</span>\n<span');

        const wrapper = document.createElement('div');
        wrapper.innerHTML = html;

        const seg1 = wrapper.querySelector('.reading-seg[data-uid="mn26:3.1"]');
        const seg2 = wrapper.querySelector('.reading-seg[data-uid="mn26:3.2"]');
        const seg3 = wrapper.querySelector('.reading-seg[data-uid="mn26:3.3"]');
        const seg4 = wrapper.querySelector('.reading-seg[data-uid="mn26:3.4"]');
        const seg5 = wrapper.querySelector('.reading-seg[data-uid="mn26:3.5"]');

        expect(seg1.textContent).toBe('เมื่อพระองค์ตรัสว่า  พระองค์จึงตอบว่า ');
        expect(seg1.classList.contains('reading-seg--th-sentence-end')).toBe(false); // ends with ':'
        expect(seg2.classList.contains('reading-seg--th-sentence-end')).toBe(true);  // source ends with '.' and single trailing space
        expect(seg3.classList.contains('reading-seg--th-sentence-end')).toBe(false); // already has 2 trailing spaces
        expect(seg4.classList.contains('reading-seg--th-sentence-end')).toBe(false); // ellipsis '...'
        expect(seg5.classList.contains('reading-seg--th-sentence-end')).toBe(false); // explicit '.' in translation

        // Incremental edit: adding two trailing spaces clears the CSS boundary hint; removing one restores it.
        updateReadingPreviewSegment(wrapper, {
            uid: 'mn26:3.2',
            sourceText: sourceData['mn26:3.2'],
            targetText: 'เพื่อพักกลางวันกันเถิด  ',
            mode: 'translation',
            targetMuid: 'translation-th-dhiranandi',
        });
        expect(seg2.textContent).toBe('เพื่อพักกลางวันกันเถิด  ');
        expect(seg2.classList.contains('reading-seg--th-sentence-end')).toBe(false);

        updateReadingPreviewSegment(wrapper, {
            uid: 'mn26:3.2',
            sourceText: sourceData['mn26:3.2'],
            targetText: 'เพื่อพักกลางวันกันเถิด ',
            mode: 'translation',
            targetMuid: 'translation-th-dhiranandi',
        });
        expect(seg2.classList.contains('reading-seg--th-sentence-end')).toBe(true);

        // Controller sets lang="th" on the preview container and CSS preserves spaces & sentence-end padding.
        const state = fetchTranslation();
        state.translations = [
            { muid: 'root-pli-ms', isSource: true, data: { 'mn26:3.2': 'Pabbajituṁ.' } },
            { muid: 'translation-th-dhiranandi', canEdit: true, data: { 'mn26:3.2': 'เพื่อพักกลางวันกันเถิด ' } },
            { muid: 'translation-zh-test', canEdit: false, data: { 'mn26:3.2': '禅修。' } },
        ];
        state.readingPreviewTargetMuid = 'translation-th-dhiranandi';
        const previewContainer = document.createElement('div');
        state.renderReadingPreview(previewContainer);
        expect(previewContainer.getAttribute('lang')).toBe('th');

        state.readingPreviewTargetMuid = 'translation-zh-test';
        state.renderReadingPreview(previewContainer);
        expect(previewContainer.getAttribute('lang')).toBe('zh');

        expect(translationCssContent).toContain('.reading-preview__content[lang="th"]');
        expect(translationCssContent).toContain('white-space: break-spaces;');
        expect(translationCssContent).toContain('padding-right: 0.35em;');
    });

    test('buildReadingPreviewHtml supports bilingual mode, fallback without HTML, and strips XSS', () => {
        const html = buildReadingPreviewHtml({
            uids: ['mn1:1.1', 'mn1:1.2'],
            htmlData: null,
            sourceData: {
                'mn1:1.1': 'Evaṁ me sutaṁ',
                'mn1:1.2': '<img src=x onerror="alert(1)">Source',
            },
            targetData: {
                'mn1:1.1': 'Thus have I heard',
                'mn1:1.2': '<script>alert(1)</script><a href="javascript:alert(1)">bad</a>',
            },
            mode: 'bilingual',
        });

        const wrapper = document.createElement('div');
        wrapper.innerHTML = html;

        expect(wrapper.querySelectorAll('p')).toHaveLength(2);
        const firstSeg = wrapper.querySelector('.reading-seg[data-uid="mn1:1.1"]');
        expect(firstSeg.classList.contains('reading-seg--bilingual')).toBe(true);
        expect(firstSeg.querySelector('.reading-seg__root').textContent).toBe('Evaṁ me sutaṁ');
        expect(firstSeg.querySelector('.reading-seg__trans').textContent).toBe('Thus have I heard');

        expect(wrapper.querySelectorAll('script, img')).toHaveLength(0);
        const secondSeg = wrapper.querySelector('.reading-seg[data-uid="mn1:1.2"]');
        expect(secondSeg.querySelector('.reading-seg__root').textContent).toBe('Source');
        expect(secondSeg.querySelector('.reading-seg__trans').textContent).toBe('bad');
        expect(html).not.toContain('<script');
        expect(html).not.toContain('onerror');
        expect(html).not.toContain('javascript:');

        const sanitizedTemplate = sanitizeReadingHtml(
            '<p dir="ltr" lang="pi"><span data-uid="x:1" tabindex="0" data-evil="1" onclick="x()">ok</span>' +
            '<script>alert(1)</script><img src=x onerror="alert(1)">' +
            '<a href="javascript:alert(1)">bad</a><a href="https://suttacentral.net">good</a><a href="#sec1">frag</a></p>',
        );
        expect(sanitizedTemplate).toContain('data-uid="x:1"');
        expect(sanitizedTemplate).toContain('tabindex="0"');
        expect(sanitizedTemplate).toContain('dir="ltr"');
        expect(sanitizedTemplate).toContain('lang="pi"');
        expect(sanitizedTemplate).toContain('href="https://suttacentral.net"');
        expect(sanitizedTemplate).toContain('href="#reading-preview-anchor-sec1"');
        expect(sanitizedTemplate).not.toContain('data-evil');
        expect(sanitizedTemplate).not.toContain('onclick');
        expect(sanitizedTemplate).not.toContain('<script');
        expect(sanitizedTemplate).not.toContain('<img');
        expect(sanitizedTemplate).not.toContain('javascript:');
    });

    test('updateReadingPreviewSegment mutates only the target segment in O(1)', () => {
        const container = document.createElement('div');
        container.innerHTML = buildReadingPreviewHtml({
            uids: ['sn1.1:1.1', 'sn1.1:1.2'],
            htmlData: {
                'sn1.1:1.1': '<p>{}',
                'sn1.1:1.2': '{}</p>',
            },
            sourceData: {
                'sn1.1:1.1': 'Root 1',
                'sn1.1:1.2': 'Root 2',
            },
            targetData: {
                'sn1.1:1.1': 'Trans 1',
                'sn1.1:1.2': '',
            },
            mode: 'translation',
        });

        const untouchedNode = container.querySelector('.reading-seg[data-uid="sn1.1:1.1"]');
        const targetNode = container.querySelector('.reading-seg[data-uid="sn1.1:1.2"]');

        expect(targetNode.classList.contains('reading-seg--untranslated')).toBe(true);

        const updated = updateReadingPreviewSegment(container, {
            uid: 'sn1.1:1.2',
            sourceText: 'Root 2',
            targetText: 'Trans 2',
            mode: 'translation',
        });

        expect(updated).toBe(true);
        expect(container.querySelector('.reading-seg[data-uid="sn1.1:1.1"]')).toBe(untouchedNode);
        expect(container.querySelector('.reading-seg[data-uid="sn1.1:1.2"]')).toBe(targetNode);
        expect(targetNode.textContent).toBe('Trans 2');
        expect(targetNode.classList.contains('reading-seg--untranslated')).toBe(false);
        expect(targetNode.hasAttribute('data-untranslated')).toBe(false);

        expect(updateReadingPreviewSegment(container, {
            uid: 'missing:1',
            sourceText: '',
            targetText: 'x',
            mode: 'translation',
        })).toBe(false);
    });

    test('syncReadingPreviewActiveUid updates active highlight and optionally scrolls', () => {
        const container = document.createElement('div');
        container.innerHTML = buildReadingPreviewHtml({
            uids: ['sn1.1:1.1', 'sn1.1:1.2'],
            htmlData: null,
            sourceData: { 'sn1.1:1.1': 'A', 'sn1.1:1.2': 'B' },
            targetData: { 'sn1.1:1.1': '甲', 'sn1.1:1.2': '乙' },
            activeUid: 'sn1.1:1.1',
        });

        const seg1 = container.querySelector('.reading-seg[data-uid="sn1.1:1.1"]');
        const seg2 = container.querySelector('.reading-seg[data-uid="sn1.1:1.2"]');
        seg2.scrollIntoView = jest.fn();

        syncReadingPreviewActiveUid(container, 'sn1.1:1.2', { scrollIntoView: true });
        expect(seg1.classList.contains('reading-seg--active')).toBe(false);
        expect(seg2.classList.contains('reading-seg--active')).toBe(true);
        expect(seg2.scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'center' });
    });

    test('renders safe inline tags like <em>This</em> consistently on initial render and incremental edits while stripping unsafe HTML', () => {
        const container = document.createElement('div');
        container.innerHTML = buildReadingPreviewHtml({
            uids: ['dhp274:1', 'dhp274:2'],
            htmlData: {
                'dhp274:1': "<blockquote class='gatha'><p><span class='verse-line'>{}</span>",
                'dhp274:2': "<span class='verse-line'>{}</span></p></blockquote>",
            },
            sourceData: {
                'dhp274:1': 'Eseva maggo natthañño,',
                'dhp274:2': 'dassanassa visuddhiyā;',
            },
            targetData: {
                'dhp274:1': '<em>This</em> is the path, there is no other ',
                'dhp274:2': 'for the purification of vision.',
            },
            mode: 'translation',
        });

        const seg1 = container.querySelector('.reading-seg[data-uid="dhp274:1"]');
        expect(seg1.querySelector('em')?.textContent).toBe('This');
        expect(seg1.textContent).toBe('This is the path, there is no other ');

        expect(updateReadingPreviewSegment(container, {
            uid: 'dhp274:2',
            sourceText: 'dassanassa visuddhiyā;',
            targetText: '<div>to purify</div> <strong>insight</strong><script>alert(1)</script><img src=x onerror="alert(1)"><a href="javascript:alert(1)">bad</a>',
            mode: 'translation',
        })).toBe(true);
        const seg2 = container.querySelector('.reading-seg[data-uid="dhp274:2"]');
        expect(seg2.querySelector('strong')?.textContent).toBe('insight');
        expect(seg2.querySelector('div, script, img')).toBeNull();
        expect(seg2.innerHTML).not.toContain('javascript:');
        expect(seg2.textContent).toBe('to purify insightbad');

        expect(updateReadingPreviewSegment(container, {
            uid: 'dhp274:1',
            sourceText: 'Eseva maggo natthañño,',
            targetText: '<em>This and a < b',
            mode: 'translation',
        })).toBe(true);
        expect(seg1.querySelector('em')).not.toBeNull();
        expect(seg1.textContent).toBe('This and a < b');

        const bilingualContainer = document.createElement('div');
        bilingualContainer.innerHTML = buildReadingPreviewHtml({
            uids: ['dhp274:1'],
            htmlData: { 'dhp274:1': "<p><span class='verse-line'>{}</span></p>" },
            sourceData: { 'dhp274:1': '<i>Eseva</i> maggo' },
            targetData: { 'dhp274:1': '<em>This</em> is the path' },
            mode: 'bilingual',
        });
        const biSeg = bilingualContainer.querySelector('.reading-seg[data-uid="dhp274:1"]');
        expect(biSeg.querySelector('.reading-seg__root i')?.textContent).toBe('Eseva');
        expect(biSeg.querySelector('.reading-seg__trans em')?.textContent).toBe('This');

        expect(updateReadingPreviewSegment(bilingualContainer, {
            uid: 'dhp274:1',
            sourceText: '<i>Eseva</i> maggo',
            targetText: '<cite>Only</cite> this path<script>alert(1)</script>',
            mode: 'bilingual',
        })).toBe(true);
        expect(biSeg.querySelector('.reading-seg__trans cite')?.textContent).toBe('Only');
        expect(biSeg.querySelector('.reading-seg__trans script')).toBeNull();
        expect(biSeg.querySelector('.reading-seg__trans').textContent).toBe('Only this path');
    });

    test('preserves and resolves internal sutta links consistently across render, template sanitize, and incremental edits without triggering segment locate', () => {
        const cases = [
            ['/sn22', 'https://suttacentral.net/sn22'],
            ['/sn22.26', 'https://suttacentral.net/sn22.26'],
            ['/dn1#2.13.4', 'https://suttacentral.net/dn1#2.13.4'],
            ['/pli-tv-kd1/en/brahmali#22.1.1', 'https://suttacentral.net/pli-tv-kd1/en/brahmali#22.1.1'],
            ['/sn-mahavaggasamyutta', 'https://suttacentral.net/sn-mahavaggasamyutta'],
            ['/mn-salayatanavagga', 'https://suttacentral.net/mn-salayatanavagga'],
            ['/vinaya', 'https://suttacentral.net/vinaya'],
            ['/discourses-guide-sujato', 'https://suttacentral.net/discourses-guide-sujato'],
        ];

        const container = document.createElement('div');
        container.innerHTML = buildReadingPreviewHtml({
            uids: ['guide:1', 'guide:2'],
            htmlData: {
                'guide:1': '<p>{}</p>',
                'guide:2': '<p><a href="/sn-mahavaggasamyutta">SN 45-54</a> {}</p>',
            },
            targetData: {
                'guide:1': cases.map(([href], i) => `<a class="ref" href="${href}">Ref ${i}</a>`).join(' ') +
                    ' <a href="#cow">Cow</a> <a href="/admin">Admin</a> <a href="/api/v1/users">API</a> <a href="/static/app.js">Static</a> <a href="/sn22/../admin">Trav</a> <a href="//evil.com/sn22">Proto</a>',
                'guide:2': 'See also <a href="/sn22.26">SN 22.26</a>.',
            },
        });

        const seg1 = container.querySelector('.reading-seg[data-uid="guide:1"]');
        for (const [index, [, expected]] of cases.entries()) {
            const link = Array.from(seg1.querySelectorAll('a')).find(a => a.textContent === `Ref ${index}`);
            expect(link.getAttribute('href')).toBe(expected);
            expect(link.getAttribute('target')).toBe('_blank');
            expect(link.getAttribute('rel')).toBe('noopener noreferrer');
        }

        const hashLink = Array.from(seg1.querySelectorAll('a')).find(a => a.textContent === 'Cow');
        expect(hashLink.getAttribute('href')).toBe('#reading-preview-anchor-cow');
        expect(hashLink.hasAttribute('target')).toBe(false);
        expect(hashLink.hasAttribute('rel')).toBe(false);

        for (const forbiddenLabel of ['Admin', 'API', 'Static', 'Trav', 'Proto']) {
            const stripped = Array.from(seg1.querySelectorAll('a')).find(a => a.textContent === forbiddenLabel);
            expect(stripped.hasAttribute('href')).toBe(false);
        }

        const templateLink = Array.from(container.querySelectorAll('a')).find(a => a.textContent === 'SN 45-54');
        expect(templateLink.getAttribute('href')).toBe('https://suttacentral.net/sn-mahavaggasamyutta');
        expect(templateLink.getAttribute('target')).toBe('_blank');

        expect(updateReadingPreviewSegment(container, {
            uid: 'guide:1',
            targetText: 'Updated <a href="/sn-mahavaggasamyutta">SN 45-54</a> and <a href="/admin">Admin</a>',
            mode: 'translation',
        })).toBe(true);
        const updatedSuttaLink = Array.from(seg1.querySelectorAll('a')).find(a => a.textContent === 'SN 45-54');
        expect(updatedSuttaLink.getAttribute('href')).toBe('https://suttacentral.net/sn-mahavaggasamyutta');
        expect(updatedSuttaLink.getAttribute('target')).toBe('_blank');
        expect(updatedSuttaLink.getAttribute('rel')).toBe('noopener noreferrer');
        const updatedAdminLink = Array.from(seg1.querySelectorAll('a')).find(a => a.textContent === 'Admin');
        expect(updatedAdminLink.hasAttribute('href')).toBe(false);

        const doc = new DOMParser().parseFromString(translationHtmlContent, 'text/html');
        const panel = new Function(`return (${doc.querySelector('.project-container').getAttribute('x-data')});`)();
        panel.activeDetailPanel = 'preview';
        const focus = jest.fn();
        const clickEvent = new MouseEvent('click', { bubbles: true, cancelable: true });
        updatedSuttaLink.dispatchEvent(clickEvent);
        panel.locateSegmentFromPreview(clickEvent, focus);
        expect(focus).not.toHaveBeenCalled();
    });

    test('maps fragment links and target IDs as scoped pairs across initial render, incremental updates, host ID collision, and bilingual mode', () => {
        const hostSearch = document.createElement('input');
        hostSearch.id = 'search';
        document.body.appendChild(hostSearch);

        const preview = document.createElement('div');
        document.body.appendChild(preview);
        preview.innerHTML = buildReadingPreviewHtml({
            uids: ['similes:2', 'similes:26', 'similes:30'],
            htmlData: {
                'similes:2': '<p>{}</p>',
                'similes:26': '<h2>{}</h2>',
                'similes:30': '<dl><dt id="cow">{}</dt></dl>',
            },
            targetData: {
                'similes:2': "<a href='#a'>A</a> · <a href='#cow'>Cow</a> · <a href='#search'>Jump</a>",
                'similes:26': "<a id='a'>A</a>",
                'similes:30': "<a id='search'>Search term</a>",
            },
        });

        const linkA = preview.querySelector('.reading-seg[data-uid="similes:2"] a[href^="#reading-preview-anchor-a"]');
        expect(linkA).not.toBeNull();
        const targetA = document.getElementById(linkA.getAttribute('href').slice(1));
        expect(targetA).not.toBeNull();
        expect(targetA.textContent).toBe('A');
        expect(targetA.closest('.reading-seg').dataset.uid).toBe('similes:26');

        const linkCow = preview.querySelector('.reading-seg[data-uid="similes:2"] a[href="#reading-preview-anchor-cow"]');
        expect(document.getElementById(linkCow.getAttribute('href').slice(1)).tagName).toBe('DT');

        const linkSearch = preview.querySelector('.reading-seg[data-uid="similes:2"] a[href="#reading-preview-anchor-search"]');
        const targetSearch = document.getElementById(linkSearch.getAttribute('href').slice(1));
        expect(targetSearch).not.toBe(hostSearch);
        expect(targetSearch.textContent).toBe('Search term');

        expect(updateReadingPreviewSegment(preview, {
            uid: 'similes:26',
            targetText: "<a id='b'>B</a>",
            mode: 'translation',
        })).toBe(true);
        expect(updateReadingPreviewSegment(preview, {
            uid: 'similes:2',
            targetText: "<a href='#b'>B</a>",
            mode: 'translation',
        })).toBe(true);

        const updatedLinkB = preview.querySelector('.reading-seg[data-uid="similes:2"] a');
        expect(updatedLinkB.getAttribute('href')).toBe('#reading-preview-anchor-b');
        const updatedTargetB = document.getElementById(updatedLinkB.getAttribute('href').slice(1));
        expect(updatedTargetB).not.toBeNull();
        expect(updatedTargetB.textContent).toBe('B');

        const biPreview = document.createElement('div');
        document.body.appendChild(biPreview);
        biPreview.innerHTML = buildReadingPreviewHtml({
            uids: ['similes:26'],
            htmlData: { 'similes:26': '<h2>{}</h2>' },
            sourceData: { 'similes:26': "<a id='a'>A</a>" },
            targetData: { 'similes:26': "<a id='a'>甲</a>" },
            mode: 'bilingual',
        });
        expect(biPreview.querySelectorAll('[id="reading-preview-anchor-a"]')).toHaveLength(1);
        expect(biPreview.querySelector('.reading-seg__trans [id="reading-preview-anchor-a"]')?.textContent).toBe('甲');

        expect(updateReadingPreviewSegment(biPreview, {
            uid: 'similes:26',
            sourceText: "<a id='c'>C</a>",
            targetText: "<a id='c'>丙</a>",
            mode: 'bilingual',
        })).toBe(true);
        expect(biPreview.querySelectorAll('[id="reading-preview-anchor-c"]')).toHaveLength(1);
        expect(biPreview.querySelector('.reading-seg__trans [id="reading-preview-anchor-c"]')?.textContent).toBe('丙');
    });

    test('isReadingPreviewOverlayLayout checks 1024px media query and falls back to innerWidth', () => {
        const origMatchMedia = window.matchMedia;
        const origInnerWidth = window.innerWidth;
        try {
            window.matchMedia = jest.fn(query => ({ matches: query === '(max-width: 1024px)' }));
            expect(isReadingPreviewOverlayLayout()).toBe(true);
            expect(window.matchMedia).toHaveBeenCalledWith('(max-width: 1024px)');

            window.matchMedia = jest.fn(() => ({ matches: false }));
            expect(isReadingPreviewOverlayLayout()).toBe(false);

            window.matchMedia = undefined;
            Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
            expect(isReadingPreviewOverlayLayout()).toBe(true);

            Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1280 });
            expect(isReadingPreviewOverlayLayout()).toBe(false);
        } finally {
            window.matchMedia = origMatchMedia;
            Object.defineProperty(window, 'innerWidth', { configurable: true, value: origInnerWidth });
        }
    });
});

describe('translation integration for reading preview and verse counters', () => {
    beforeEach(() => {
        document.body.innerHTML = '';
        localStorage.clear();
        jest.useFakeTimers();
    });

    afterEach(() => {
        jest.useRealTimers();
        jest.restoreAllMocks();
    });

    test('focusSegmentInGrid scrolls, focuses target textarea, and highlights row temporarily', () => {
        const state = fetchTranslation();
        state.muid = 'translation-zh-test';
        state.translations = [
            { muid: 'root-pli-ms', isSource: true, data: { 'dhp1:1': 'Manopubbaṅgamā dhammā' } },
            { muid: 'translation-zh-test', canEdit: true, data: { 'dhp1:1': '诸法意先导' } },
        ];

        const row = document.createElement('div');
        row.className = 'translation-row';
        row.dataset.uid = 'dhp1:1';
        const textarea = document.createElement('textarea');
        textarea.id = 'translation-textarea-translation-zh-test-dhp1:1';
        textarea.scrollIntoView = jest.fn();
        textarea.focus = jest.fn();
        row.appendChild(textarea);
        document.body.appendChild(row);

        state.focusSegmentInGrid('dhp1:1');

        expect(state.activeSegmentUid).toBe('dhp1:1');
        expect(textarea.scrollIntoView).toHaveBeenCalledWith({
            behavior: 'smooth',
            block: 'center',
            inline: 'nearest',
        });
        expect(textarea.focus).toHaveBeenCalledWith({ preventScroll: true });
        expect(row.classList.contains('translation-row--preview-located')).toBe(true);

        jest.advanceTimersByTime(1250);
        expect(row.classList.contains('translation-row--preview-located')).toBe(false);
    });

    test('shouldShowVerseCounter and getVerseCounter respond only to verse segments on root/translation columns', () => {
        const state = fetchTranslation();
        state.htmlProjectName = 'html-pli-ms';
        state.htmlProject = {
            muid: 'html-pli-ms',
            data: {
                'dhp1:0.4': "<h2 class='sutta-title'>{}</h2>",
                'dhp1:1': "<blockquote class='gatha'><p><span class='verse-line'>{}</span>",
            },
        };
        const rootCol = {
            muid: 'root-pli-ms',
            isSource: true,
            data: { 'dhp1:0.4': 'Title', 'dhp1:1': 'Manopubbaṅgamā dhammā' },
        };
        const transCol = {
            muid: 'translation-zh-test',
            canEdit: true,
            data: { 'dhp1:0.4': '标题', 'dhp1:1': '諸法意先導，' },
        };
        const commentCol = {
            muid: 'comment-zh-test',
            canEdit: true,
            data: { 'dhp1:0.4': '', 'dhp1:1': '注释文本' },
        };
        state.translations = [rootCol, transCol, commentCol];
        state.refreshVerseSegments();

        expect(state.shouldShowVerseCounter(rootCol, 'dhp1:0.4')).toBe(false);
        expect(state.shouldShowVerseCounter(transCol, 'dhp1:0.4')).toBe(false);
        expect(state.shouldShowVerseCounter(rootCol, 'dhp1:1')).toBe(true);
        expect(state.shouldShowVerseCounter(transCol, 'dhp1:1')).toBe(true);
        expect(state.shouldShowVerseCounter(commentCol, 'dhp1:1')).toBe(false);

        expect(state.getVerseCounter(rootCol, 'dhp1:1').label).toBe('8 syl');
        expect(state.getVerseCounter(transCol, 'dhp1:1').label).toBe('5 字');
    });

    test('setValue updates the mounted preview container in O(1) when active', () => {
        const state = fetchTranslation();
        const rootCol = {
            muid: 'root-pli-ms',
            isSource: true,
            data: { 'dhp1:1': 'Manopubbaṅgamā dhammā' },
        };
        const transCol = {
            muid: 'translation-zh-test',
            canEdit: true,
            data: { 'dhp1:1': '' },
        };
        state.translations = [rootCol, transCol];
        state.muid = 'translation-zh-test';
        state.htmlProject = {
            muid: 'html-pli-ms',
            data: { 'dhp1:1': "<blockquote class='gatha'><p><span class='verse-line'>{}</span></p></blockquote>" },
        };

        const container = document.createElement('div');
        state.setReadingPreviewContainer(container);
        state.setReadingPreviewActive(true);

        const segBefore = container.querySelector('.reading-seg[data-uid="dhp1:1"]');
        expect(segBefore.classList.contains('reading-seg--untranslated')).toBe(true);

        state.setValue(transCol, 'dhp1:1', '諸法意先導');
        const segAfter = container.querySelector('.reading-seg[data-uid="dhp1:1"]');
        expect(segAfter).toBe(segBefore);
        expect(segAfter.textContent).toBe('諸法意先導');
        expect(segAfter.classList.contains('reading-seg--untranslated')).toBe(false);
    });

    test('saving the main HTML project preserves edits made before the response arrives', async () => {
        const state = fetchTranslation();
        const muid = 'html-pli-ms';
        const uid = 'sn1.1:2.1';
        const initial = '<p>{}</p>';
        const submitted = '<blockquote>{}</blockquote>';
        const later = '<p><em>{}</em></p>';
        const previousUrl = window.location.href;
        window.history.replaceState(null, '', '/translation?source=root-pli-ms&muid=html-pli-ms&prefix=sn1.1');
        state.loadCurrentUserForTranslation = jest.fn();
        state.loadAvailableTags = jest.fn();
        state.loadHyphenatedPrefixRanges = jest.fn();
        state.fetchRemarkUsers = jest.fn().mockResolvedValue([]);
        state.fetchRelatedProjects = jest.fn().mockResolvedValue([muid]);
        state.fetchData = jest.fn(async project => ({
            data: { [uid]: project === muid ? initial : 'Root' },
            can_edit: true,
        }));
        try {
            await state.initialize();
        } finally {
            window.history.replaceState(null, '', previousUrl);
        }

        const column = state.translations.find(project => project.muid === muid);
        const badge = document.createElement('sc-bilara-translation-edit-status');
        badge.id = `translation-badge-${muid}-${uid}`;
        document.body.appendChild(badge);
        let acknowledge;
        const response = { ok: true, json: async () => ({ materialized: true }) };
        global.requestWithTokenRetry = jest.fn().mockResolvedValue(response)
            .mockReturnValueOnce(new Promise(resolve => { acknowledge = resolve; }));

        state.setValue(column, uid, submitted);
        const saving = state.updateHandler(muid, { [uid]: submitted });
        state.setValue(column, uid, later);
        acknowledge(response);
        await saving;

        expect(column.data[uid]).toBe(later);
        expect(state.htmlProject.data[uid]).toBe(submitted);
        expect(state.dirtySegments[`${muid}:${uid}`]).toBe(submitted);
        expect(state.htmlDraftOverrides[uid]).toBe(later);
        expect(state.hasUnsavedChanges()).toBe(true);
        expect(badge.status).toBe('');

        await state.updateHandler(muid, { [uid]: column.data[uid] });
        expect(state.htmlProject.data[uid]).toBe(later);
        expect(state.hasUnsavedChanges()).toBe(false);
        expect(state.htmlDraftOverrides).toEqual({});
        expect(badge.status).toBe(BadgeStatus.COMMITTED);
    });

    test.each([true, false])('orders consecutive saves for the same column (first succeeds: %s)', async firstSucceeds => {
        const state = fetchTranslation();
        const muid = 'html-pli-ms';
        const uid = 'sn1.1:2.1';
        const prose = '<p>{}</p>';
        const verse = '<blockquote class="gatha">{}</blockquote>';
        const heading = '<h2>{}</h2>';
        const root = { muid: 'root-pli-ms', isSource: true, data: { [uid]: 'Dhammo' } };
        const html = { muid, canEdit: true, data: { [uid]: prose } };
        state.prefix = 'sn1.1';
        state.translations = [root, html];
        state.htmlProjectName = muid;
        state.htmlProject = { muid, data: { ...html.data } };
        const preview = document.createElement('div');
        state.setReadingPreviewContainer(preview);
        state.setReadingPreviewActive(true);

        let acknowledgeFirst;
        const ok = { ok: true, json: async () => ({ materialized: true }) };
        global.requestWithTokenRetry = jest.fn().mockResolvedValue(ok)
            .mockReturnValueOnce(new Promise(resolve => { acknowledgeFirst = resolve; }));
        const submit = markup => {
            state.setValue(html, uid, markup);
            return state.handleEnter({ target: document.createElement('textarea') }, uid, markup, html);
        };

        const first = submit(verse);
        const second = submit(heading);
        expect(requestWithTokenRetry).toHaveBeenCalledTimes(1);
        expect(state.hasUnsavedChanges()).toBe(true);

        if (firstSucceeds) {
            acknowledgeFirst(ok);
            await first;
        } else {
            acknowledgeFirst({ ok: false, json: async () => ({ detail: 'Save failed' }) });
            await expect(first).rejects.toThrow('Save failed');
        }
        await second;
        jest.runOnlyPendingTimers();

        expect(requestWithTokenRetry.mock.calls.map(([, options]) => JSON.parse(options.body))).toEqual([
            { [uid]: verse }, { [uid]: heading },
        ]);
        expect(state.htmlProject.data[uid]).toBe(heading);
        expect(preview.querySelector(`.reading-seg[data-uid="${uid}"]`).parentElement.tagName).toBe('H2');
        expect(state.getVerseCounter(root, uid)).toBeNull();
        expect(state.hasUnsavedChanges()).toBe(false);
    });

    test('keeps saved HTML layout and verse counters after hiding the HTML related column', async () => {
        jest.useRealTimers();
        const state = fetchTranslation();
        state.prefix = 'sn1.1';
        state.muid = 'translation-zh-test';
        state.htmlProjectName = 'html-pli-ms';
        state.htmlProject = {
            canEdit: false,
            muid: 'html-pli-ms',
            prefix: 'sn1.1',
            data: { 'sn1.1:2.1': '<p>{}</p>' },
        };
        const rootCol = {
            muid: 'root-pli-ms',
            isSource: true,
            data: { 'sn1.1:2.1': 'Manopubbaṅgamā dhammā' },
        };
        const transCol = {
            muid: 'translation-zh-test',
            canEdit: true,
            data: { 'sn1.1:2.1': '諸法意先導' },
        };
        state.translations = [rootCol, transCol];
        state.refreshVerseSegments();

        const container = document.createElement('div');
        state.setReadingPreviewContainer(container);
        state.setReadingPreviewActive(true);

        expect(state.shouldShowVerseCounter(transCol, 'sn1.1:2.1')).toBe(false);
        expect(container.querySelector('blockquote.gatha')).toBeNull();

        global.requestWithTokenRetry = jest.fn(async (url, opts) => {
            if (url === 'projects/html-pli-ms/sn1.1/' && (!opts || opts.method !== 'PATCH')) {
                return {
                    ok: true,
                    json: async () => ({
                        data: { 'sn1.1:2.1': '<p>{}</p>' },
                        can_edit: true,
                        materialized: true,
                        structure_revision: 'rev-1',
                    }),
                };
            }
            if (url === 'projects/html-pli-ms/sn1.1/' && opts?.method === 'PATCH') {
                return {
                    ok: true,
                    json: async () => ({ materialized: true }),
                };
            }
            throw new Error(`Unexpected request: ${url}`);
        });

        await state.toggleRelatedProject('html-pli-ms');
        const htmlCol = state.translations.find(t => t.muid === 'html-pli-ms');
        expect(htmlCol).toBeDefined();

        const badge = document.createElement('sc-bilara-translation-edit-status');
        badge.id = 'translation-badge-html-pli-ms-sn1.1:2.1';
        document.body.appendChild(badge);

        const verseTemplate = "<blockquote class='gatha'><p><span class='verse-line'>{}</span></p></blockquote>";
        state.setValue(htmlCol, 'sn1.1:2.1', verseTemplate);
        await state.updateHandler('html-pli-ms', { 'sn1.1:2.1': verseTemplate });
        expect(badge.status).toBe(BadgeStatus.COMMITTED);

        await state.toggleRelatedProject('html-pli-ms');
        expect(state.translations.some(t => t.muid === 'html-pli-ms')).toBe(false);
        expect(container.querySelector('blockquote.gatha')).not.toBeNull();
        expect(container.querySelector('span.verse-line')).not.toBeNull();
        expect(state.shouldShowVerseCounter(transCol, 'sn1.1:2.1')).toBe(true);
        expect(state.getVerseCounter(transCol, 'sn1.1:2.1').label).toBe('5 字');
    });

    test.each(['translation-zh-other', 'html-pli-ms'])('hiding a %s column with unsaved edits confirms before discarding dirty state', async project => {
        const state = fetchTranslation();
        state.prefix = 'sn1.1';
        state.htmlProjectName = 'html-pli-ms';
        state.htmlProject = {
            canEdit: false,
            muid: 'html-pli-ms',
            prefix: 'sn1.1',
            data: { 'sn1.1:2.1': '<p>{}</p>' },
        };
        const rootCol = { muid: 'root-pli-ms', isSource: true, data: { 'sn1.1:2.1': 'Manopubbaṅgamā dhammā' } };
        const col = {
            muid: project,
            canEdit: true,
            data: { 'sn1.1:2.1': project.startsWith('html-') ? '<p>{}</p>' : '旧译' },
        };
        state.translations = [rootCol, col];
        const preview = document.createElement('div');
        state.setReadingPreviewContainer(preview);
        state.setReadingPreviewActive(true);

        state.setValue(
            col,
            'sn1.1:2.1',
            project.startsWith('html-') ? "<blockquote class='gatha'><p><span class='verse-line'>{}</span></p></blockquote>" : '新草稿',
        );
        expect(state.hasUnsavedChanges()).toBe(true);

        const confirmSpy = jest.spyOn(window, 'confirm').mockReturnValueOnce(false);
        expect(await state.toggleRelatedProject(project)).toBe(false);
        expect(confirmSpy).toHaveBeenCalledTimes(1);
        expect(state.translations.some(t => t.muid === project)).toBe(true);
        expect(state.hasUnsavedChanges()).toBe(true);

        confirmSpy.mockReturnValueOnce(true);
        expect(await state.toggleRelatedProject(project)).toBe(true);
        expect(state.translations.some(t => t.muid === project)).toBe(false);
        expect(state.dirtySegments).toEqual({});
        expect(state.htmlDraftOverrides).toEqual({});
        expect(state.hasUnsavedChanges()).toBe(false);
        expect(state.htmlProject.data['sn1.1:2.1']).toBe('<p>{}</p>');
        expect(preview.querySelector('blockquote.gatha')).toBeNull();
    });

    test.each(['html-pli-ms', 'translation-zh-test'])('first load checks the grid revision and retries with fresh rows (target: %s)', async target => {
        const state = fetchTranslation();
        const root = 'root-pli-ms';
        const html = 'html-pli-ms';
        const uid = 'sn1.1:1.2';
        const movedUid = 'sn1.1:1.3';
        const originalUrl = window.location.href;
        window.history.replaceState({}, '', `?prefix=sn1.1&source=${root}&muid=${target}`);
        state.loadHyphenatedPrefixRanges = jest.fn();
        state.loadCurrentUserForTranslation = jest.fn();
        state.loadAvailableTags = jest.fn();
        state.fetchRemarkUsers = jest.fn().mockResolvedValue([]);
        state.fetchRelatedProjects = jest.fn().mockResolvedValue([html]);
        let revision = 'before';
        const writes = [];
        global.requestWithTokenRetry = jest.fn(async (url, options) => {
            if (options?.method === 'PATCH') {
                writes.push(options);
                return { ok: true, json: async () => ({ materialized: true }) };
            }
            const snapshot = revision;
            let data = {};
            if (url === `projects/${root}/sn1.1/`) {
                data = snapshot === 'before' ? { [uid]: 'Original' } : { [uid]: 'New', [movedUid]: 'Original' };
                revision = 'after';
            } else if (url === `projects/${html}/sn1.1/`) {
                data = { [uid]: '', [movedUid]: '<p>{}</p>' };
            }
            return { ok: true, json: async () => ({ data, can_edit: true, structure_revision: snapshot }) };
        });
        try {
            await state.init();
            expect(state.loadError).toMatch(/structure has changed/i);
            expect(state.structureRevisions[html]).toBeUndefined();
            expect(state.htmlProject).toBeNull();
            expect(state.translations.some(column => column.muid === html)).toBe(false);
            expect(writes).toHaveLength(0);

            await state.init();
            expect(state.loadError).toBe('');
            expect(state.translations.find(column => column.isSource).data[movedUid]).toBe('Original');
            if (target !== html) expect(await state.toggleRelatedProject(html)).toBe(true);
            const column = state.translations.find(item => item.muid === html);
            state.setValue(column, movedUid, '<h2>{}</h2>');
            await state.handleEnter({ target: document.createElement('textarea') }, movedUid, column.data[movedUid], column);
            expect(writes).toHaveLength(1);
            expect(writes[0].headers['X-Structure-Revision']).toBe('after');
            expect(JSON.parse(writes[0].body)).toEqual({ [movedUid]: '<h2>{}</h2>' });
        } finally {
            window.removeEventListener('beforeunload', state._beforeUnloadHandler);
            window.history.replaceState({}, '', originalUrl);
        }
    });

    test('toggleRelatedProject blocks opening a column whose structure revision differs from source and shows a toast', async () => {
        const state = fetchTranslation();
        state.prefix = 'dhp146-156';
        state.sourceMuid = 'root-pli-ms';
        state.structureRevisions = { 'root-pli-ms': 'rev-1' };
        state.translations = [{ muid: 'root-pli-ms', isSource: true, data: { 'dhp148:4': 'Original' } }];

        const toast = { show: jest.fn() };
        document.querySelector.mockImplementation(selector => (selector === 'sc-bilara-toast' ? toast : null));
        global.requestWithTokenRetry = jest.fn().mockResolvedValueOnce({
            ok: true,
            json: async () => ({
                data: { 'dhp148:4': 'Other' },
                can_edit: true,
                structure_revision: 'rev-2',
            }),
        });

        expect(await state.toggleRelatedProject('translation-en-test')).toBe(false);
        expect(state.translations.some(t => t.muid === 'translation-en-test')).toBe(false);
        expect(state.structureRevisions['translation-en-test']).toBeUndefined();
        expect(toast.show).toHaveBeenCalledWith(expect.stringMatching(/structure has changed/i), 'error', 6000);
    });

    test('locateSegmentFromPreview closes preview before focusing on overlay layout, and keeps preview open on desktop', () => {
        const doc = new DOMParser().parseFromString(translationHtmlContent, 'text/html');
        const containerEl = doc.querySelector('.project-container');
        const panelState = new Function(`return (${containerEl.getAttribute('x-data')});`)();
        const nextTicks = [];
        panelState.$nextTick = cb => nextTicks.push(cb);
        panelState.activeDetailPanel = 'preview';
        const segment = document.createElement('span');
        segment.className = 'reading-seg';
        const click = { type: 'click', target: segment };

        const origMatchMedia = window.matchMedia;
        const dispatchSpy = jest.spyOn(window, 'dispatchEvent');
        try {
            window.matchMedia = jest.fn(() => ({ matches: true }));
            const locateMobile = jest.fn();
            segment.dataset.uid = 'sn1.1:1.1';
            panelState.locateSegmentFromPreview(click, locateMobile);

            expect(panelState.readingPreviewVisible).toBe(false);
            expect(panelState.activeDetailPanel).toBe('none');
            expect(dispatchSpy).toHaveBeenCalledWith(
                expect.objectContaining({ type: 'detail-panel-state', detail: { panel: 'none' } }),
            );
            expect(locateMobile).not.toHaveBeenCalled();
            expect(nextTicks).toHaveLength(1);
            nextTicks.shift()();
            expect(locateMobile).toHaveBeenCalledWith('sn1.1:1.1');

            panelState.activeDetailPanel = 'preview';
            window.matchMedia = jest.fn(() => ({ matches: false }));
            const locateDesktop = jest.fn();
            segment.dataset.uid = 'sn1.1:1.2';
            panelState.locateSegmentFromPreview(click, locateDesktop);

            expect(panelState.readingPreviewVisible).toBe(true);
            expect(locateDesktop).toHaveBeenCalledWith('sn1.1:1.2');
        } finally {
            window.matchMedia = origMatchMedia;
            dispatchSpy.mockRestore();
        }
    });

    test('UI templates wire Preview toggle, search-segment-saved listener, x-effect activation, and verse counter', () => {
        expect(projectHeaderContent).toContain('project-header__preview-toggle');
        expect(projectHeaderContent).toContain("$dispatch('toggle-reading-preview')");
        expect(projectHeaderContent).toContain('@detail-panel-state.window');

        expect(translationHtmlContent).toContain('<script src="./static/js/reading-preview.js"></script>');
        expect(translationHtmlContent).toContain('@search-segment-saved.window="applySearchSegmentSave($event.detail)"');
        expect(translationHtmlContent).toContain('x-init="$watch(\'readingPreviewVisible\', active => setReadingPreviewActive(active))"');
        expect(translationHtmlContent).not.toContain('x-effect="setReadingPreviewActive(');
        expect(translationHtmlContent).toContain('toggleReadingPreview(force)');
        expect(translationHtmlContent).toContain('class="project-container__detail-panel__reading reading-preview"');
        expect(translationHtmlContent).toContain('class="translation-cell__verse-counter"');
        expect(translationHtmlContent).toContain('setActiveSegmentUid(uid)');
        expect(translationHtmlContent).not.toContain('failedSearchDrafts');
        expect(translationHtmlContent).not.toContain('dialog-column-structure-conflict');
        expect(translationCssContent).toContain('.reading-preview__content');
        expect(translationCssContent).toContain('.translation-cell__verse-counter');
        expect(translationCssContent).not.toContain('tailwind');
    });
});

describe('search panel segment save sync and navigation guard', () => {
    const uid = 'dhp148:4';
    const muid = 'translation-zh-test';
    const prefix = 'dhp146-156';
    const revision = 'structure-1';
    const ok = { ok: true, json: async () => ({ materialized: true }) };
    let state, column, panel, preview, onSearchSaved;

    beforeEach(async () => {
        document.body.innerHTML = '';
        localStorage.clear();
        state = fetchTranslation();
        state.prefix = prefix;
        state.sourceMuid = 'root-pli-ms';
        state.structureRevisions = { [muid]: revision, [state.sourceMuid]: revision };
        column = { muid, prefix, canEdit: true, data: { [uid]: '' } };
        state.translations = [{ muid: state.sourceMuid, isSource: true, data: { [uid]: 'Original' } }, column];
        state.updateProgress();
        preview = document.createElement('div');
        state.setReadingPreviewContainer(preview);

        onSearchSaved = event => state.applySearchSegmentSave(event.detail);
        window.addEventListener('search-segment-saved', onSearchSaved);

        panel = search();
        panel.results = { [uid]: { [muid]: '' } };
        panel.resultPrefixes = { [uid]: { [muid]: prefix } };
        panel._buildResultEntries();

        global.requestWithTokenRetry = jest.fn().mockResolvedValueOnce({
            ok: true,
            json: async () => ({ can_edit: true, data: { [uid]: '' }, structure_revision: revision }),
        });
        await panel.searchResultFocus(uid, muid);
    });

    afterEach(() => {
        window.removeEventListener('search-segment-saved', onSearchSaved);
        jest.restoreAllMocks();
    });

    test.each(['searchResultSave', 'submitReplacement'])('%s dispatches search-segment-saved and updates grid, progress, and preview', async method => {
        requestWithTokenRetry.mockResolvedValueOnce(ok);
        state.setReadingPreviewActive(true);
        panel.searchResultInput(uid, muid, '新译文');

        await panel[method](uid, muid, '新译文');

        expect(column.data[uid]).toBe('新译文');
        expect(preview.textContent).toBe('新译文');
        expect(state.progressState.translated).toBe(1);
        expect(state.hasUnsavedChanges()).toBe(false);
    });

    test('search save updates HTML layout cache, verse counters, and preview even when HTML column is hidden', async () => {
        const htmlMuid = 'html-pli-ms';
        const prose = '<p>{}</p>';
        const verse = '<blockquote class="gatha">{}</blockquote>';
        state.htmlProjectName = htmlMuid;
        state.htmlProject = { muid: htmlMuid, prefix, data: { [uid]: prose } };
        state.setReadingPreviewActive(true);

        panel.results = { [uid]: { [htmlMuid]: prose } };
        panel.resultPrefixes = { [uid]: { [htmlMuid]: prefix } };
        panel._buildResultEntries();
        requestWithTokenRetry
            .mockResolvedValueOnce({
                ok: true,
                json: async () => ({ can_edit: true, data: { [uid]: prose }, structure_revision: revision }),
            })
            .mockResolvedValueOnce(ok);

        await panel.searchResultFocus(uid, htmlMuid);
        panel.searchResultInput(uid, htmlMuid, verse);
        await panel.searchResultSave(uid, htmlMuid, verse);

        expect(state.htmlProject.data[uid]).toBe(verse);
        expect(state.isVerseSegment(uid)).toBe(true);
        expect(preview.querySelector('blockquote.gatha')?.textContent).toBe('Original');
    });

    test('preserves newer grid draft and clears dirty flag when search save matches the grid draft', () => {
        state.setValue(column, uid, '网格草稿');
        expect(state.hasUnsavedChanges()).toBe(true);

        state.applySearchSegmentSave({ muid, prefix, uid, value: '搜索译文', revision, materialized: true });
        expect(column.data[uid]).toBe('网格草稿');
        expect(state.dirtySegments[`${muid}:${uid}`]).toBe('搜索译文');
        expect(state.hasUnsavedChanges()).toBe(true);

        state.applySearchSegmentSave({ muid, prefix, uid, value: '网格草稿', revision, materialized: true });
        expect(state.hasUnsavedChanges()).toBe(false);
        expect(state.dirtySegments).toEqual({});
    });

    test.each(['other file', 'stale revision', 'active structureDraft'])('ignores search-segment-saved when %s', reason => {
        if (reason === 'other file') {
            state.applySearchSegmentSave({ muid, prefix: 'other-prefix', uid, value: '新译文', revision });
        } else if (reason === 'stale revision') {
            state.applySearchSegmentSave({ muid, prefix, uid, value: '新译文', revision: 'old-revision' });
        } else {
            state.structureDraft = { preview: { operation: 'split' } };
            state.applySearchSegmentSave({ muid, prefix, uid, value: '新译文', revision });
        }

        expect(column.data[uid]).toBe('');
    });

    test('waits for an in-flight save before paging and aborts paging if the save fails', async () => {
        let finishSave;
        requestWithTokenRetry.mockImplementationOnce(() => new Promise(resolve => { finishSave = resolve; }));

        panel.searchResultInput(uid, muid, '待保存译文');
        const saving = panel.searchResultSave(uid, muid, '待保存译文');

        panel.prefetchedData = { results: { 'dn1:1': { [muid]: '下一页' } }, prefixes: { 'dn1:1': { [muid]: prefix } } };
        const paging = panel.nextHandler();
        // Paging does not switch results while the save is still in flight.
        expect(panel.results[uid][muid]).toBe('待保存译文');

        finishSave({ ok: false, status: 500, json: async () => ({ detail: 'Save failed' }) });
        await expect(saving).rejects.toThrow('Save failed');
        await paging;

        // Failed save keeps current page and draft intact.
        expect(panel.results[uid][muid]).toBe('待保存译文');
        expect(panel.prefetchedData).not.toBeNull();

        // Successful save settles and then lets paging proceed.
        requestWithTokenRetry
            .mockResolvedValueOnce(ok)
            .mockResolvedValueOnce({ ok: true, json: async () => ({ results: {}, prefixes: {} }) });
        const retrySave = panel.searchResultSave(uid, muid, '待保存译文');
        await panel.nextHandler();
        await retrySave;

        expect(panel.results['dn1:1'][muid]).toBe('下一页');
        expect(column.data[uid]).toBe('待保存译文');
    });

    test('queues an updated Enter save while an earlier save is in flight and skips duplicate Enter for the same text', async () => {
        const badge = document.createElement('sc-bilara-translation-edit-status');
        badge.id = `search-badge-${muid}-${uid}`;
        document.body.appendChild(badge);

        let finishFirst;
        let finishSecond;
        requestWithTokenRetry
            .mockImplementationOnce(() => new Promise(resolve => { finishFirst = resolve; }))
            .mockImplementationOnce(() => new Promise(resolve => { finishSecond = resolve; }));

        state.setReadingPreviewActive(true);
        panel.searchResultInput(uid, muid, '第一版');
        const firstSave = panel.searchResultSave(uid, muid, '第一版');

        // Duplicate Enter with the same in-flight text does not queue another PATCH.
        await panel.searchResultSave(uid, muid, '第一版');
        expect(requestWithTokenRetry).toHaveBeenCalledTimes(2); // focus GET + first PATCH

        // Editing to a new value and pressing Enter queues a second PATCH after the first settles.
        panel.searchResultInput(uid, muid, '第二版');
        const secondSave = panel.searchResultSave(uid, muid, '第二版');
        expect(requestWithTokenRetry).toHaveBeenCalledTimes(2);

        finishFirst(ok);
        await firstSave;
        expect(requestWithTokenRetry).toHaveBeenCalledTimes(3);

        finishSecond(ok);
        await secondSave;

        const patches = requestWithTokenRetry.mock.calls
            .filter(([, options]) => options?.method === 'PATCH')
            .map(([, options]) => JSON.parse(options.body)[uid]);
        expect(patches).toEqual(['第一版', '第二版']);
        expect(panel.originalValues[`${uid}::${muid}`]).toBe('第二版');
        expect(column.data[uid]).toBe('第二版');
        expect(preview.textContent).toBe('第二版');
        expect(badge.status).toBe(BadgeStatus.COMMITTED);
    });

    test('clears committed badge if the segment is edited again before the in-flight save finishes without Enter', async () => {
        const badge = document.createElement('sc-bilara-translation-edit-status');
        badge.id = `search-badge-${muid}-${uid}`;
        document.body.appendChild(badge);

        let finishFirst;
        requestWithTokenRetry
            .mockImplementationOnce(() => new Promise(resolve => { finishFirst = resolve; }))
            .mockResolvedValueOnce(ok);

        panel.searchResultInput(uid, muid, '第一版');
        const firstSave = panel.searchResultSave(uid, muid, '第一版');
        expect(badge.status).toBe(BadgeStatus.PENDING);

        // User edits again without pressing Enter yet.
        panel.searchResultInput(uid, muid, '未提交草稿');
        finishFirst(ok);
        await firstSave;

        expect(panel.originalValues[`${uid}::${muid}`]).toBe('第一版');
        expect(badge.status).toBe('');

        await panel.searchResultSave(uid, muid, '未提交草稿');
        expect(requestWithTokenRetry).toHaveBeenCalledTimes(3); // focus GET + 2 PATCHes
        expect(badge.status).toBe(BadgeStatus.COMMITTED);
    });
});
