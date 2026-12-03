const fs = require('fs');
const path = require('path');

const readingPreviewJsContent = fs.readFileSync(
    path.resolve(__dirname, '../reading-preview.js'),
    'utf8',
);
const translationLinterJsContent = fs.readFileSync(
    path.resolve(__dirname, '../translation-linter.js'),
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
const translationHtmlContent = fs.readFileSync(
    path.resolve(__dirname, '../../../translation.html'),
    'utf8',
);
const translationCssContent = fs.readFileSync(
    path.resolve(__dirname, '../../css/pages/translation.css'),
    'utf8',
);

Object.assign(global, new Function(`
    ${readingPreviewJsContent}
    ${translationLinterJsContent}
    ${utilsJsContent}
    ${translationJsContent}
    return {
        BadgeStatus,
        lintTranslationSegments,
        checkPairedPunctuation,
        checkWhitespaceAndPunctuation,
        checkLengthRatioAndResidue,
        checkIntraSuttaConsistency,
        checkNumberConsistency,
        fetchTranslation,
    };
`)());

describe('translation-linter pure rules', () => {
    test('paired punctuation handles cross-segment quotes, detects mismatches/HTML offsets, and exempts English apostrophes', () => {
        const cleanZh = lintTranslationSegments({
            uids: ['sn1.1:1.1', 'sn1.1:1.2', 'sn1.1:1.3'],
            sourceData: {
                'sn1.1:1.1': 'Evaṁ me sutaṁ.',
                'sn1.1:1.2': 'Idamavoca bhagavā.',
                'sn1.1:1.3': 'Attamanā te bhikkhū.',
            },
            targetData: {
                'sn1.1:1.1': '“比丘们！',
                'sn1.1:1.2': '你们应当这样修学',
                'sn1.1:1.3': '。”',
            },
            targetMuid: 'translation-zh-test',
        });
        expect(cleanZh.issues.filter(i => i.rule === 'punctuation')).toEqual([]);

        const crossSectionReset = lintTranslationSegments({
            uids: ['sn1.1:1.1', 'sn1.2:0.1', 'sn1.2:1.1'],
            sourceData: {
                'sn1.1:1.1': 'Sentence one.',
                'sn1.2:0.1': 'Next sutta',
                'sn1.2:1.1': 'Sentence two.',
            },
            targetData: {
                'sn1.1:1.1': '“漏掉闭合引号。',
                'sn1.2:0.1': '下一经',
                'sn1.2:1.1': '“正常闭合。”',
            },
            targetMuid: 'translation-zh-test',
        });
        expect(crossSectionReset.issues.filter(i => i.code === 'unclosed-quote')).toHaveLength(1);
        expect(crossSectionReset.issues.find(i => i.code === 'unclosed-quote').uid).toBe('sn1.1:1.1');

        const mixedAndInline = lintTranslationSegments({
            uids: ['sn1.1:1.1', 'sn1.1:1.2'],
            sourceData: {
                'sn1.1:1.1': 'Text one.',
                'sn1.1:1.2': 'Text two.',
            },
            targetData: {
                'sn1.1:1.1': '<a href="https://suttacentral.net"><em>Buddha</em></a>（混配)',
                'sn1.1:1.2': '他说"半角引号"。',
            },
            targetMuid: 'translation-zh-test',
        });
        const mixedIssue = mixedAndInline.issues.find(i => i.code === 'mixed-bracket');
        expect(mixedIssue).toBeDefined();
        expect(mixedIssue.severity).toBe('error');
        expect(mixedAndInline.targetMuid).toBe('translation-zh-test');
        expect(mixedAndInline.issues.find(i => i.code === 'ascii-quote-in-cjk')).toBeDefined();
        // Offset maps past inline tags directly to the mismatched ASCII ')'.
        expect('<a href="https://suttacentral.net"><em>Buddha</em></a>（混配)'[mixedIssue.offset]).toBe(')');

        const englishPossessives = lintTranslationSegments({
            uids: ['sn1.1:1.1', 'sn1.1:1.2'],
            sourceData: {
                'sn1.1:1.1': 'Buddhavacana.',
                'sn1.1:1.2': 'Sāvakas.',
            },
            targetData: {
                'sn1.1:1.1': '<em>Buddha</em>’s teaching doesn’t waver, ‘even here’.',
                'sn1.1:1.2': 'The bhikkhus’ robes were clean.',
            },
            targetMuid: 'translation-en-sujato',
        });
        expect(englishPossessives.issues.filter(i => i.rule === 'punctuation')).toEqual([]);

        const multiLangQuotes = lintTranslationSegments({
            uids: ['mn26:1.1', 'mn26:1.2'],
            sourceData: {
                'mn26:1.1': '“Evaṁ me sutaṁ.”',
                'mn26:1.2': '“Kathaṁ nu tvaṁ?”',
            },
            targetData: {
                'mn26:1.1': 'Und so gingen Lehrmeister und Zögling: „Widersprachen einander diametral.“ ',
                'mn26:1.2': 'Er fragte: ‚Wirklich?‘ ',
            },
            targetMuid: 'translation-de-sabbamitta',
        });
        expect(multiLangQuotes.issues.filter(i => i.rule === 'punctuation' || i.rule === 'whitespace')).toEqual([]);

        const deBadQuotes = lintTranslationSegments({
            uids: ['mn26:1.1', 'mn27:1.1'],
            sourceData: { 'mn26:1.1': 'One.', 'mn27:1.1': 'Two.' },
            targetData: {
                'mn26:1.1': '„Nicht geschlossen. ',
                'mn27:1.1': 'Nur rechts geschlossen.“ ',
            },
            targetMuid: 'translation-de-sabbamitta',
        });
        expect(deBadQuotes.issues.filter(i => i.rule === 'punctuation').map(i => i.code)).toEqual([
            'unclosed-quote',
            'extra-quote',
        ]);

        const plClean = lintTranslationSegments({
            uids: ['mn1:1.1', 'mn1:1.2'],
            sourceData: { 'mn1:1.1': 'One.', 'mn1:1.2': 'Two.' },
            targetData: { 'mn1:1.1': '„Poprawny cytat”. ', 'mn1:1.2': '»Drugi cytat« – dobrze. ' },
            targetMuid: 'translation-pl-kowalski',
        });
        expect(plClean.issues.filter(i => i.rule === 'punctuation')).toEqual([]);

        const srClean = lintTranslationSegments({
            uids: ['dn10:1.1'],
            sourceData: { 'dn10:1.1': 'One.' },
            targetData: { 'dn10:1.1': '„On reče: ’Dobro bi bilo.’”. ' },
            targetMuid: 'translation-sr-test',
        });
        expect(srClean.issues.filter(i => i.rule === 'punctuation')).toEqual([]);

        const frClean = lintTranslationSegments({
            uids: ['mn1:1.1'],
            sourceData: { 'mn1:1.1': 'One.' },
            targetData: { 'mn1:1.1': '« Voici la phrase ». ' },
            targetMuid: 'translation-fr-noe',
        });
        expect(frClean.issues.filter(i => i.rule === 'punctuation')).toEqual([]);
    });

    test('whitespace and terminal punctuation obey CJK, Indic, Burmese, Lao, and Bilara trailing space conventions', () => {
        const enClean = lintTranslationSegments({
            uids: ['sn1.1:0.1', 'sn1.1:1.1'],
            sourceData: {
                'sn1.1:0.1': 'Oghataraṇasutta',
                'sn1.1:1.1': 'Evaṁ me sutaṁ. ',
            },
            targetData: {
                'sn1.1:0.1': 'Crossing the Flood',
                'sn1.1:1.1': 'So I have heard. ',
            },
            targetMuid: 'translation-en-sujato',
            htmlData: { 'sn1.1:0.1': '<h1>{}</h1>', 'sn1.1:1.1': '<p>{}</p>' },
        });
        expect(enClean.issues.filter(i => i.rule === 'whitespace')).toEqual([]);

        // Bilara stores a single trailing space across all languages including CJK.
        const zhSingleTrail = lintTranslationSegments({
            uids: ['sn1.1:1.1'],
            sourceData: { 'sn1.1:1.1': 'Evaṁ me sutaṁ. ' },
            targetData: { 'sn1.1:1.1': '如是我闻。 ' },
            targetMuid: 'translation-zh-test',
        });
        expect(zhSingleTrail.issues.filter(i => i.rule === 'whitespace')).toEqual([]);

        const issuesRes = lintTranslationSegments({
            uids: ['sn1.1:1.1', 'sn1.1:1.2', 'sn1.1:1.3'],
            sourceData: {
                'sn1.1:1.1': 'Sentence one.',
                'sn1.1:1.2': 'Sentence two?',
                'sn1.1:1.3': 'Sentence three.',
            },
            targetData: {
                'sn1.1:1.1': ' 开头和末尾多空格  ',
                'sn1.1:1.2': '中间  双空格却漏标点',
                'sn1.1:1.3': 'Two trailing spaces  ',
            },
            targetMuid: 'translation-zh-test',
        });
        const wsCodes = issuesRes.issues.filter(i => i.rule === 'whitespace').map(i => i.code);
        expect(wsCodes).toContain('leading-whitespace');
        expect(wsCodes).toContain('trailing-whitespace');
        expect(wsCodes).toContain('double-whitespace');
        expect(wsCodes).toContain('missing-terminal-punctuation');

        // Multi-script sentence terminators (Devanagari ।, Burmese ။) and Lao without periods do not trigger false positives.
        expect(lintTranslationSegments({
            uids: ['dn1:1.1'],
            sourceData: { 'dn1:1.1': 'Evaṁ me sutaṁ.' },
            targetData: { 'dn1:1.1': 'एक समय भगवंत विहार कर रहे थे। ' },
            targetMuid: 'translation-hi-test',
        }).issues.filter(i => i.rule === 'whitespace')).toEqual([]);

        expect(lintTranslationSegments({
            uids: ['dn1:1.1'],
            sourceData: { 'dn1:1.1': 'Evaṁ me sutaṁ.' },
            targetData: { 'dn1:1.1': 'မိန့်ဆိုတော်မူ၏။ ' },
            targetMuid: 'translation-my-test',
        }).issues.filter(i => i.rule === 'whitespace')).toEqual([]);

        expect(lintTranslationSegments({
            uids: ['dn1:1.1'],
            sourceData: { 'dn1:1.1': 'Evaṁ me sutaṁ.' },
            targetData: { 'dn1:1.1': 'ຂ້າພະເຈົ້າໄດ້ຟັງມາແລ້ວດັ່ງນີ້ ' },
            targetMuid: 'translation-lo-test',
        }).issues.filter(i => i.rule === 'whitespace')).toEqual([]);

        const enDoubleTrail = lintTranslationSegments({
            uids: ['sn1.1:1.1'],
            sourceData: { 'sn1.1:1.1': 'Evaṁ me sutaṁ.' },
            targetData: { 'sn1.1:1.1': 'So I have heard.  ' },
            targetMuid: 'translation-en-sujato',
        });
        expect(enDoubleTrail.issues.map(i => i.code)).toContain('trailing-whitespace');
    });

    test('whitespace linter allows Thai two-space sentence breaks and no period while catching 3+ spaces', () => {
        const thClean = lintTranslationSegments({
            uids: ['mn26:3.1', 'mn26:3.2'],
            sourceData: {
                'mn26:3.1': 'Bhagavā āmantesi. Tena samayena.',
                'mn26:3.2': 'Pabbajituṁ.',
            },
            targetData: {
                'mn26:3.1': 'พระพุทธเจ้าตรัสแล้ว  ครั้งนั้น ',
                'mn26:3.2': 'เพื่อพักกลางวันกันเถิด  ',
            },
            targetMuid: 'translation-th-dhiranandi',
        });
        expect(thClean.issues.filter(i => i.rule === 'whitespace')).toEqual([]);

        const thBad = lintTranslationSegments({
            uids: ['mn26:3.1', 'mn26:3.2'],
            sourceData: {
                'mn26:3.1': 'Bhagavā āmantesi.',
                'mn26:3.2': 'Pabbajituṁ.',
            },
            targetData: {
                'mn26:3.1': ' หน้ามีช่องว่าง   สามช่อง',
                'mn26:3.2': 'ท้ายสามช่อง   ',
            },
            targetMuid: 'translation-th-dhiranandi',
        });
        const badCodes = thBad.issues.filter(i => i.rule === 'whitespace').map(i => i.code);
        expect(badCodes).toContain('leading-whitespace');
        expect(badCodes).toContain('double-whitespace');
        expect(badCodes).toContain('trailing-whitespace');
        expect(badCodes).not.toContain('missing-terminal-punctuation');
    });

    test('length ratio and residue catch placeholders, untranslated Pali, and extreme short/long text without false positives on short segments', () => {
        const res = lintTranslationSegments({
            uids: ['sn1.1:1.1', 'sn1.1:1.2', 'sn1.1:1.3', 'sn1.1:1.4'],
            sourceData: {
                'sn1.1:1.1': 'Evaṁ me sutaṁ.',
                'sn1.1:1.2': 'Tena samayena bhagavā sāvatthiyaṁ viharati jetavane anāthapiṇḍikassa ārāme.',
                'sn1.1:1.3': 'Kathañca bhikkhave ariyasāvako sīlasampanno hoti.',
                'sn1.1:1.4': 'Tatra kho bhagavā bhikkhū āmantesi.',
            },
            targetData: {
                'sn1.1:1.1': '如是',
                'sn1.1:1.2': '一时。',
                'sn1.1:1.3': 'TODO 比丘如何具备戒行？',
                'sn1.1:1.4': '佛陀对比丘说：这里有 Nibbāna 和 bhikkhū。',
            },
            targetMuid: 'translation-zh-test',
        });

        const byUid = uid => res.issues.filter(i => i.uid === uid && i.rule === 'residue').map(i => i.code);
        expect(byUid('sn1.1:1.1')).toEqual([]);
        expect(byUid('sn1.1:1.2')).toContain('length-too-short');
        expect(byUid('sn1.1:1.3')).toContain('placeholder-residue');
        expect(byUid('sn1.1:1.4')).toContain('untranslated-pali');

        const enRes = lintTranslationSegments({
            uids: ['sn1.1:1.1', 'sn1.1:1.2'],
            sourceData: {
                'sn1.1:1.1': 'Bhikkhu dhammam deseti jetavane.',
                'sn1.1:1.2': 'Bhikkhu dhammaṁ deseti vihāre.',
            },
            targetData: {
                'sn1.1:1.1': 'The bhikkhu teaches the Dhamma.',
                'sn1.1:1.2': 'Bhikkhu dhammaṁ deseti vihāre.',
            },
            targetMuid: 'translation-en-sujato',
        });
        expect(enRes.issues.filter(i => i.uid === 'sn1.1:1.1' && i.rule === 'residue')).toEqual([]);
        expect(enRes.issues.filter(i => i.uid === 'sn1.1:1.2' && i.rule === 'residue').map(i => i.code)).toContain('untranslated-segment');
    });

    test('intra-sutta consistency groups identical Pali segments with divergent translations sorted by frequency', () => {
        const res = lintTranslationSegments({
            uids: ['sn1.1:1.1', 'sn1.1:1.2', 'sn1.1:1.3', 'sn1.1:2.1'],
            sourceData: {
                'sn1.1:1.1': '<em>Bhikkhu</em> paññavā hoti.',
                'sn1.1:1.2': 'Bhikkhu paññavā hoti.',
                'sn1.1:1.3': 'Bhikkhu paññavā hoti.',
                'sn1.1:2.1': 'Sabbe saṅkhārā aniccā.',
            },
            targetData: {
                'sn1.1:1.1': '比丘具足智慧。',
                'sn1.1:1.2': '比丘有慧。',
                'sn1.1:1.3': '比丘具足智慧。',
                'sn1.1:2.1': '',
            },
            targetMuid: 'translation-zh-test',
        });

        expect(res.consistencyGroups).toHaveLength(1);
        expect(res.consistencyGroups[0].sourceText).toBe('Bhikkhu paññavā hoti.');
        expect(res.consistencyGroups[0].variants).toEqual([
            { text: '比丘具足智慧。', uids: ['sn1.1:1.1', 'sn1.1:1.3'] },
            { text: '比丘有慧。', uids: ['sn1.1:1.2'] },
        ]);
        expect(res.issues.filter(i => i.rule === 'consistency')).toHaveLength(1);
    });

    test('number consistency verifies Pali compound numerals in Chinese and English and avoids non-numeric false positives', () => {
        const zhPass = lintTranslationSegments({
            uids: ['sn1.1:1.1', 'sn1.1:1.2', 'sn1.1:1.3'],
            sourceData: {
                'sn1.1:1.1': 'Ekaṁ samayaṁ bhagavā pañcasatehi bhikkhūhi saddhiṁ viharati.',
                'sn1.1:1.2': 'Ariyo aṭṭhaṅgiko maggo, pañcakkhandhā ca sattānaṁ hitāya.',
                'sn1.1:1.3': 'Caturāsītisahassāni nava cīvaraṁ “kathaṁ” ti.',
            },
            targetData: {
                'sn1.1:1.1': '一时，世尊与五百比丘共住。',
                'sn1.1:1.2': '八圣道分与五蕴为众生谋利益。',
                'sn1.1:1.3': '八万四千件新衣，“如何”。',
            },
            targetMuid: 'translation-zh-test',
        });
        expect(zhPass.issues.filter(i => i.rule === 'numbers')).toEqual([]);

        const enPass = lintTranslationSegments({
            uids: ['sn1.1:1.1'],
            sourceData: {
                'sn1.1:1.1': 'Pañcakkhandhā ariyo aṭṭhaṅgiko maggo dvattiṁsa mahāpurisalakkhaṇāni.',
            },
            targetData: {
                'sn1.1:1.1': 'The five aggregates, the noble eightfold path, and the thirty-two marks.',
            },
            targetMuid: 'translation-en-sujato',
        });
        expect(enPass.issues.filter(i => i.rule === 'numbers')).toEqual([]);

        const zhMismatch = lintTranslationSegments({
            uids: ['sn1.1:1.1'],
            sourceData: {
                'sn1.1:1.1': 'Pañcasatehi bhikkhūhi saddhiṁ.',
            },
            targetData: {
                'sn1.1:1.1': '与五十比丘共住。',
            },
            targetMuid: 'translation-zh-test',
        });
        const numIssues = zhMismatch.issues.filter(i => i.rule === 'numbers');
        expect(numIssues).toHaveLength(1);
        expect(numIssues[0].message).toContain('500');
        expect(numIssues[0].message).toContain('50');

        // Pali false-positive guards: satā (mindful), Chanda (desire), tikkhindriye (sharp faculties).
        const paliGuard = lintTranslationSegments({
            uids: ['sn1.1:1.1', 'an1.1:1.1'],
            sourceData: {
                'sn1.1:1.1': 'Satā bhikkhū tikkhindriye chandena.',
                'an1.1:1.1': 'Channaṁ dhammānaṁ.',
            },
            targetData: {
                'sn1.1:1.1': 'Mindful mendicants with sharp faculties and enthusiasm.',
                'an1.1:1.1': '６つの法。',
            },
            targetMuid: 'translation-jpn-kawasaki',
        });
        expect(paliGuard.issues.filter(i => i.rule === 'numbers')).toEqual([]);

        // Languages without built-in number-word parsers ignore Pali word numerals, but still catch missing Arabic digits.
        const deNums = lintTranslationSegments({
            uids: ['mn1:1.1', 'mn1:1.2'],
            sourceData: {
                'mn1:1.1': 'Cattāro satipaṭṭhānā.',
                'mn1:1.2': '500 bhikkhū.',
            },
            targetData: {
                'mn1:1.1': 'Die vier Grundlagen der Achtsamkeit.',
                'mn1:1.2': 'Fünfhundert Mönche.',
            },
            targetMuid: 'translation-de-sabbamitta',
        });
        expect(deNums.issues.filter(i => i.uid === 'mn1:1.1' && i.rule === 'numbers')).toEqual([]);
        expect(deNums.issues.filter(i => i.uid === 'mn1:1.2' && i.rule === 'numbers')).toHaveLength(1);

        // Thai and Lao script numerals (e.g. ๓, ໓) are normalized before comparison.
        const thLoNums = lintTranslationSegments({
            uids: ['pli-tv-bi-pm:11.0', 'pli-tv-bi-pm:12.0'],
            sourceData: {
                'pli-tv-bi-pm:11.0': 'Pārājika 3.',
                'pli-tv-bi-pm:12.0': 'Pārājika 4.',
            },
            targetData: {
                'pli-tv-bi-pm:11.0': 'ปาราชิก ๓. ',
                'pli-tv-bi-pm:12.0': 'ປາລາຊິກ ໔. ',
            },
            targetMuid: 'translation-th-jayasaro',
        });
        expect(thLoNums.issues.filter(i => i.rule === 'numbers')).toEqual([]);
    });
});

describe('translation QA controller & UI integration', () => {
    beforeEach(() => {
        jest.restoreAllMocks();
        document.body.innerHTML = '<sl-dialog class="dialog-translation-qa"></sl-dialog><sc-bilara-toast></sc-bilara-toast>';
        global.document.querySelector = selector => Document.prototype.querySelector.call(document, selector);
        global.requestWithTokenRetry = jest.fn().mockResolvedValue({
            ok: true,
            json: async () => ({ materialized: true }),
        });
        global.hideBadge = jest.fn();
        global.displayBadge = jest.fn();
        global.confirm = jest.fn(() => true);
        global.window.confirm = global.confirm;
    });

    test('runs QA on both editable and read-only translation columns, opens dialog or shows toast, and resets on edit or hide', async () => {
        const dialog = document.querySelector('.dialog-translation-qa');
        dialog.show = jest.fn();
        dialog.hide = jest.fn();
        const toast = document.querySelector('sc-bilara-toast');
        toast.show = jest.fn();

        const context = fetchTranslation();
        context.prefix = 'sn1.1';
        context.sourceMuid = 'root-pli-ms';
        context.translations = [
            { muid: 'root-pli-ms', isSource: true, data: { 'sn1.1:1.1': 'Evaṁ me sutaṁ.' } },
            { muid: 'translation-zh-clean', canEdit: true, data: { 'sn1.1:1.1': '如是我闻。' } },
            { muid: 'translation-zh-ro', canEdit: false, data: { 'sn1.1:1.1': 'TODO 漏标点' } },
        ];

        const cleanRes = context.runTranslationQa('translation-zh-clean');
        expect(cleanRes.issues).toEqual([]);
        expect(context.getTranslationQaStatus('translation-zh-clean')).toBe('valid');
        expect(toast.show).toHaveBeenCalledWith(expect.stringContaining('1 segments checked'), 'success');
        expect(dialog.hide).toHaveBeenCalled();

        const roRes = context.runTranslationQa('translation-zh-ro');
        expect(roRes.summary.errors).toBeGreaterThan(0);
        expect(context.getTranslationQaStatus('translation-zh-ro')).toBe('error');
        expect(context.canFixTranslationQaColumn()).toBe(false);
        expect(dialog.show).toHaveBeenCalled();

        const cleanCol = context.translations[1];
        context.setValue(cleanCol, 'sn1.1:1.1', '修改为新译文。');
        expect(context.getTranslationQaStatus('translation-zh-clean')).toBe('idle');

        // Hiding a translation column clears its cached QA status.
        context.runTranslationQa('translation-zh-ro', { openDialog: false });
        expect(context.getTranslationQaStatus('translation-zh-ro')).toBe('error');
        await context.toggleRelatedProject('translation-zh-ro');
        expect(context.getTranslationQaStatus('translation-zh-ro')).toBe('idle');
    });

    test('focusTranslationQaIssue closes dialog, scrolls to textarea, selects exact problem range, and highlights row', () => {
        const dialog = document.querySelector('.dialog-translation-qa');
        dialog.hide = jest.fn();

        const row = document.createElement('div');
        row.className = 'translation-row';
        row.dataset.uid = 'sn1.1:1.1';
        const textarea = document.createElement('textarea');
        textarea.id = 'translation-textarea-translation-zh-test-sn1.1:1.1';
        textarea.value = '前面 TODO 后面。';
        textarea.scrollIntoView = jest.fn();
        row.appendChild(textarea);
        document.body.appendChild(row);

        jest.spyOn(window, 'requestAnimationFrame').mockImplementation(cb => cb());

        const context = fetchTranslation();
        context.translationQa.targetMuid = 'translation-zh-test';
        context.focusTranslationQaIssue({
            uid: 'sn1.1:1.1',
            muid: 'translation-zh-test',
            offset: 3,
            length: 4,
        });

        expect(dialog.hide).toHaveBeenCalled();
        expect(textarea.scrollIntoView).toHaveBeenCalled();
        expect(document.activeElement).toBe(textarea);
        expect(textarea.selectionStart).toBe(3);
        expect(textarea.selectionEnd).toBe(7);
        expect(row.classList.contains('translation-row--preview-located')).toBe(true);
    });

    test('applyConsistencyFix confirms once, batches PATCH for differing segments only, updates preview, and re-lints', async () => {
        const dialog = document.querySelector('.dialog-translation-qa');
        dialog.show = jest.fn();
        dialog.hide = jest.fn();
        const toast = document.querySelector('sc-bilara-toast');
        toast.show = jest.fn();

        const muid = 'translation-zh-test';
        const context = fetchTranslation();
        context.prefix = 'sn1.1';
        context.sourceMuid = 'root-pli-ms';
        context.structureRevisions = { [muid]: 'rev-1' };
        context.translations = [
            {
                muid: 'root-pli-ms',
                isSource: true,
                data: {
                    'sn1.1:1.1': 'Evaṁ me sutaṁ.',
                    'sn1.1:1.2': 'Evaṁ me sutaṁ.',
                    'sn1.1:1.3': 'Evaṁ me sutaṁ.',
                },
            },
            {
                muid,
                canEdit: true,
                data: {
                    'sn1.1:1.1': '如是我闻。',
                    'sn1.1:1.2': '我这样听说。',
                    'sn1.1:1.3': '如是我闻。',
                },
            },
        ];

        context.runTranslationQa(muid);
        expect(context.translationQa.consistencyGroups).toHaveLength(1);
        const group = context.translationQa.consistencyGroups[0];
        expect(context.countConsistencyDiffUids(group)).toBe(1);

        // Cancel in confirm -> no PATCH sent.
        global.confirm.mockReturnValueOnce(false);
        const cancelled = await context.applyConsistencyFix(group);
        expect(cancelled).toBe(false);
        expect(requestWithTokenRetry).not.toHaveBeenCalled();

        // Confirm -> batches PATCH only for sn1.1:1.2 and passes QA cleanly afterwards.
        global.confirm.mockReturnValueOnce(true);
        const applied = await context.applyConsistencyFix(group);
        expect(applied).toBe(true);
        expect(requestWithTokenRetry).toHaveBeenCalledTimes(1);
        expect(requestWithTokenRetry).toHaveBeenCalledWith(
            'projects/translation-zh-test/sn1.1/',
            expect.objectContaining({
                method: 'PATCH',
                body: JSON.stringify({ 'sn1.1:1.2': '如是我闻。' }),
            }),
        );
        expect(context.translations[1].data['sn1.1:1.2']).toBe('如是我闻。');
        expect(context.dirtySegments).toEqual({});
        expect(context.getTranslationQaStatus(muid)).toBe('valid');
        expect(context.translationQa.consistencyGroups).toEqual([]);
        expect(dialog.hide).toHaveBeenCalled();

        // structureDraft locks batch fix.
        context.structureDraft = { preview: { projects: [] } };
        expect(context.canFixTranslationQaColumn()).toBe(false);
        expect(await context.applyConsistencyFix(group, '别的译法。')).toBe(false);
    });

    test('translation.html wires script, column QA button, and dialog; CSS uses native variables without Tailwind', () => {
        expect(translationHtmlContent).toContain('<script src="./static/js/translation-linter.js"></script>');
        expect(translationHtmlContent).toContain('class="translation-grid__qa-button"');
        expect(translationHtmlContent).toContain('runTranslationQa(translation.muid)');
        expect(translationHtmlContent).toContain('class="dialog-translation-qa"');
        expect(translationHtmlContent).toContain('focusTranslationQaIssue(issue)');
        expect(translationHtmlContent).toContain('applyConsistencyFix(group)');
        expect(translationHtmlContent).not.toMatch(/标点|排版空白|长度与残留|经内一致|数字一致/);

        const qaSample = lintTranslationSegments({
            uids: ['sn1.1:1.1'],
            sourceData: { 'sn1.1:1.1': 'Pañcasatehi bhikkhūhi.' },
            targetData: { 'sn1.1:1.1': ' TODO ' },
            targetMuid: 'translation-zh-test',
        });
        for (const issue of qaSample.issues) {
            expect(issue.ruleLabel).toMatch(/^[A-Za-z &]+$/);
            expect(issue.message).not.toMatch(/[\u4e00-\u9fff]/);
        }

        expect(translationCssContent).toContain('.translation-grid__qa-button');
        expect(translationCssContent).toContain('.dialog-translation-qa::part(panel)');
        expect(translationCssContent).not.toMatch(/tailwind/i);
    });
});
