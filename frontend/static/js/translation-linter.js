const LINTER_CJK_LANGS = new Set(['zh', 'lzh', 'ja', 'jpn', 'ko']);
const LINTER_LOW_HIGH_LEFT_QUOTE_LANGS = new Set(['de', 'cs', 'sk', 'et', 'ru', 'bg', 'is', 'ka']);
const LINTER_LOW_HIGH_RIGHT_QUOTE_LANGS = new Set(['pl', 'sr', 'hr', 'lt', 'ro', 'hu', 'sl']);
const LINTER_INWARD_CHEVRON_LANGS = new Set(['de', 'cs', 'sk', 'pl', 'hr', 'sl', 'hu']);
const LINTER_NO_PERIOD_LANGS = new Set(['th', 'lo']);
const LINTER_NUMBER_WORD_LANGS = new Set(['zh', 'lzh', 'ja', 'jpn', 'en']);
const LINTER_RULE_LABELS = {
    punctuation: 'Punctuation',
    whitespace: 'Whitespace',
    residue: 'Residue & Length',
    consistency: 'Consistency',
    numbers: 'Numbers',
};

function _getQuoteConfig(langCode) {
    const openers = {
        '「': ['」'],
        '『': ['』'],
    };
    if (LINTER_INWARD_CHEVRON_LANGS.has(langCode)) {
        openers['»'] = ['«'];
    } else {
        openers['«'] = ['»'];
    }

    if (LINTER_LOW_HIGH_LEFT_QUOTE_LANGS.has(langCode)) {
        openers['„'] = ['“', '”'];
        openers['‚'] = ['‘', '’'];
    } else if (LINTER_LOW_HIGH_RIGHT_QUOTE_LANGS.has(langCode)) {
        openers['„'] = ['”', '“'];
        openers['‚'] = ['’', '‘'];
        openers['“'] = ['”'];
        openers['‘'] = ['’'];
        if (langCode === 'sr') {
            // Serbian Bilara translations commonly use symmetric ’...’ for nested inner quotes.
            openers['’'] = ['’'];
        }
    } else {
        openers['“'] = ['”'];
        openers['‘'] = ['’'];
        openers['„'] = ['”', '“'];
    }

    const closers = {};
    for (const [opener, expectedCloses] of Object.entries(openers)) {
        for (const close of expectedCloses) {
            if (!closers[close]) closers[close] = [];
            closers[close].push(opener);
        }
    }
    return { openers, closers };
}

const LINTER_BRACKET_PAIRS = {
    '（': '）',
    '(': ')',
    '【': '】',
    '[': ']',
};
const LINTER_BRACKET_CLOSERS = {
    '）': '（',
    ')': '(',
    '】': '【',
    ']': '[',
};
const LINTER_BRACKET_FAMILY = {
    '（': 'paren',
    '）': 'paren',
    '(': 'paren',
    ')': 'paren',
    '【': 'square',
    '】': 'square',
    '[': 'square',
    ']': 'square',
};

const LINTER_INLINE_HTML_RE = /<!--[\s\S]*?-->|<\/?[a-z][^>]*>/gi;
const LINTER_PLACEHOLDER_RE = /\b(?:TODO|FIXME|TBD|XXX)\b|(?:[?？]{2,})|【待译】|待校|\[\.\.\.\]/i;
const LINTER_PALI_DIACRITIC_RE = /[āīūṁṃṅñṭḍṇḷĀĪŪṀṂṄÑṬḌṆḶ]/;

// Longer compound numerals must be tested before shorter stems so e.g. pañcasata -> 500 is not split into 5 and 100.
const PALI_COMPOUND_NUMBER_RULES = [
    [/caturāsītisahass/i, 84000],
    [/satasahass/i, 100000],
    [/dasasahass/i, 10000],
    [/pañcasahass/i, 5000],
    [/pañcasat/i, 500],
    [/dvisat|dvīsat/i, 200],
    [/tisat|tīsat/i, 300],
    [/catusat/i, 400],
    [/chasat/i, 600],
    [/sattasat/i, 700],
    [/aṭṭhasat/i, 800],
    [/navasat/i, 900],
    [/caturāsīt/i, 84],
    [/sattatiṁs|sattatiṃs/i, 37],
    [/dvattiṁs|dvattiṃs|bāttiṁs/i, 32],
    [/aṭṭhāras/i, 18],
    [/sattaras/i, 17],
    [/soḷas/i, 16],
    [/paṇṇaras|pannaras/i, 15],
    [/cuddas|catuddas/i, 14],
    [/teras/i, 13],
    [/dvādas|bāras/i, 12],
    [/ekādas/i, 11],
    [/navut/i, 90],
    [/asīt/i, 80],
    [/sattat/i, 70],
    [/saṭṭh/i, 60],
    [/paññās|paṇṇās/i, 50],
    [/cattārīs|cattālīs/i, 40],
    [/tiṁsat|tiṃsat/i, 30],
    [/vīsat/i, 20],
    [/sahass/i, 1000],
    [/^sat(?:a|aṁ|am|āni|ehi|ānaṁ|ānam)$/i, 100],
];

const PALI_SMALL_NUMBER_RULES = [
    [/^(?:dve|duve|dvīhi|dvīsu|dvinnam|dvinnaṁ|dvipad|dviguṇ|dvividh)/i, 2],
    [/^(?:tayo|tīṇi|tīhi|tīsu|tisso|tiṇṇaṁ|tiṇṇam|tividh|tilok|tiyām)|^tik(?:a|ā|aṁ|e)?$/i, 3],
    [/^(?:cattāro|catasso|cattāri|catūhi|catūsu|catunnaṁ|catunnam|catuparis|catubbidh|caturāriy|caturang|caturaṅg|catukka|catutth)/i, 4],
    [/^pañc(?:a|ahi|annaṁ|annam|ā|akkhandh|indriy|abal|aṅg|asīl|anīvaraṇ|avidh|am)/i, 5],
    [/^cha$|^(?:chahi|channaṁ|channam|chaḷāyatan|chaḷabhiññ|chaḷaṅg|chabbidh|chaṭṭh)/i, 6],
    [/^satt(?:ahi|annaṁ|annam|asu|am|āha|abojjhaṅg|avidh|adhan|akkhattuṁ|aratana)/i, 7],
    [/^aṭṭh(?:a|ahi|annaṁ|annam|asu|aṅgik|am|avidh|āyatan|avimokkh)/i, 8],
    [/^nav(?:ahi|annaṁ|annam|asu|am|aṅg|avidh)/i, 9],
    [/^das(?:a|ahi|annaṁ|annam|asu|abal|avidh|adhā|adis|am|asīl)/i, 10],
];

const CHINESE_NUM_DIGITS = {
    '零': 0, '〇': 0,
    '一': 1, '二': 2, '两': 2, '兩': 2,
    '三': 3, '四': 4, '五': 5, '六': 6,
    '七': 7, '八': 8, '九': 9,
};
const CHINESE_NUM_UNITS = {
    '十': 10, '廿': 20, '卅': 30,
    '百': 100, '千': 1000,
    '万': 10000, '萬': 10000,
    '亿': 100000000, '億': 100000000,
};

const ENGLISH_NUMBER_WORDS = {
    zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5,
    six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
    eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
    sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
    twenty: 20, thirty: 30, forty: 40, fifty: 50,
    sixty: 60, seventy: 70, eighty: 80, ninety: 90,
    second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6,
    seventh: 7, eighth: 8, ninth: 9, tenth: 10, eleventh: 11, twelfth: 12,
    twofold: 2, threefold: 3, fourfold: 4, fivefold: 5,
    sixfold: 6, sevenfold: 7, eightfold: 8, ninefold: 9, tenfold: 10,
    twice: 2, thrice: 3,
};
const ENGLISH_SCALES = {
    hundred: 100,
    thousand: 1000,
    million: 1000000,
};

function _getLinterLangCode(muid) {
    return typeof muid === 'string' ? (muid.split('-')[1] || '').toLowerCase() : '';
}

function _stripInlineTagsWithMap(raw) {
    const source = String(raw ?? '');
    if (!source.includes('<')) {
        const map = Array.from({ length: source.length }, (_, idx) => idx);
        return { text: source, map };
    }

    const chars = [];
    const map = [];
    LINTER_INLINE_HTML_RE.lastIndex = 0;
    let cursor = 0;
    let match;
    while ((match = LINTER_INLINE_HTML_RE.exec(source)) !== null) {
        for (let i = cursor; i < match.index; i++) {
            chars.push(source[i]);
            map.push(i);
        }
        cursor = match.index + match[0].length;
    }
    for (let i = cursor; i < source.length; i++) {
        chars.push(source[i]);
        map.push(i);
    }
    return { text: chars.join(''), map };
}

function _rawSpan(map, rawLength, start, end) {
    if (!map.length || start >= map.length) {
        return { offset: rawLength, length: 0 };
    }
    const safeStart = Math.max(0, start);
    const offset = map[safeStart];
    if (end <= safeStart) {
        return { offset, length: 0 };
    }
    const lastMapped = map[Math.min(map.length - 1, end - 1)];
    return { offset, length: Math.max(1, lastMapped - offset + 1) };
}

function _isHeadingOrMetaSegment(uid, htmlTemplate) {
    if (typeof uid === 'string' && /:0\./.test(uid)) {
        return true;
    }
    return typeof htmlTemplate === 'string' && /<h[1-6]\b/i.test(htmlTemplate);
}

function _uidSectionKey(uid) {
    if (typeof uid !== 'string') return '';
    const colonIdx = uid.indexOf(':');
    return colonIdx >= 0 ? uid.slice(0, colonIdx) : uid;
}

function _makeIssue(rule, severity, uid, muid, offset, length, message, extra = {}) {
    return {
        id: `${rule}:${uid}:${offset}:${extra.code || ''}`,
        rule,
        ruleLabel: LINTER_RULE_LABELS[rule] || rule,
        severity,
        uid,
        muid,
        offset: Math.max(0, offset || 0),
        length: Math.max(0, length || 0),
        message,
        ...extra,
    };
}

function _isEnglishApostrophe(text, index, isCjk, quoteStack) {
    if (isCjk) return false;
    const prev = index > 0 ? text[index - 1] : '';
    const next = index + 1 < text.length ? text[index + 1] : '';
    // Contractions and singular possessives like Buddha's / don't sit between two letters.
    if (/[\p{L}]/u.test(prev) && /[\p{L}]/u.test(next)) {
        return true;
    }
    // Plural possessives (e.g. bhikkhus’) occur without a preceding matching open single quote.
    if (/[\p{L}]/u.test(prev) && !quoteStack.some(entry => entry.expectedCloses.includes('’'))) {
        return true;
    }
    return false;
}

function checkPairedPunctuation({ uids, parsedTargets, targetMuid, htmlData, isCjk, langCode = '' }) {
    const issues = [];
    const quoteStack = [];
    const { openers: quoteOpeners, closers: quoteClosers } = _getQuoteConfig(langCode);
    let currentSection = '';

    const flushUnclosedQuotes = () => {
        while (quoteStack.length > 0) {
            const unclosed = quoteStack.shift();
            issues.push(_makeIssue(
                'punctuation',
                'error',
                unclosed.uid,
                targetMuid,
                unclosed.offset,
                1,
                `Unclosed quote "${unclosed.char}".`,
                { code: 'unclosed-quote' },
            ));
        }
    };

    for (const uid of uids) {
        const parsed = parsedTargets.get(uid);
        if (!parsed) continue;
        const { raw, text, map } = parsed;
        if (!text.trim()) continue;

        const sectionKey = _uidSectionKey(uid);
        if (currentSection && sectionKey && sectionKey !== currentSection) {
            flushUnclosedQuotes();
        }
        currentSection = sectionKey || currentSection;

        if (_isHeadingOrMetaSegment(uid, htmlData?.[uid]) && quoteStack.length > 0) {
            flushUnclosedQuotes();
        }

        const bracketStack = [];
        let reportedAsciiParenMix = false;
        let reportedAsciiQuoteMix = false;

        for (let i = 0; i < text.length; i++) {
            const ch = text[i];

            const isOpener = Object.hasOwn(quoteOpeners, ch);
            const isCloser = Object.hasOwn(quoteClosers, ch);
            const topQuote = quoteStack.length > 0 ? quoteStack[quoteStack.length - 1] : null;
            // For languages where “ may close „ or open ”, close first when matching the stack top.
            const treatAsCloser = isCloser && (!isOpener || (topQuote && topQuote.expectedCloses.includes(ch)));

            if (isOpener && !treatAsCloser) {
                const span = _rawSpan(map, raw.length, i, i + 1);
                quoteStack.push({
                    char: ch,
                    expectedCloses: quoteOpeners[ch],
                    uid,
                    offset: span.offset,
                });
                continue;
            }

            if (isCloser) {
                if (ch === '’' && _isEnglishApostrophe(text, i, isCjk, quoteStack)) {
                    continue;
                }
                const span = _rawSpan(map, raw.length, i, i + 1);
                if (quoteStack.length === 0) {
                    issues.push(_makeIssue(
                        'punctuation',
                        'error',
                        uid,
                        targetMuid,
                        span.offset,
                        span.length,
                        `Extra closing quote "${ch}".`,
                        { code: 'extra-quote' },
                    ));
                    continue;
                }
                if (topQuote.expectedCloses.includes(ch)) {
                    quoteStack.pop();
                } else {
                    const expectedPrimary = topQuote.expectedCloses[0];
                    issues.push(_makeIssue(
                        'punctuation',
                        'error',
                        uid,
                        targetMuid,
                        span.offset,
                        span.length,
                        `Mismatched quote: expected "${expectedPrimary}", found "${ch}".`,
                        { code: 'mismatched-quote' },
                    ));
                    const matchIdx = quoteStack.map(q => q.expectedCloses.includes(ch)).lastIndexOf(true);
                    if (matchIdx >= 0) {
                        quoteStack.splice(matchIdx, 1);
                    }
                }
                continue;
            }

            if (Object.hasOwn(LINTER_BRACKET_PAIRS, ch)) {
                const span = _rawSpan(map, raw.length, i, i + 1);
                bracketStack.push({
                    char: ch,
                    expectedClose: LINTER_BRACKET_PAIRS[ch],
                    offset: span.offset,
                });
                continue;
            }

            if (Object.hasOwn(LINTER_BRACKET_CLOSERS, ch)) {
                const span = _rawSpan(map, raw.length, i, i + 1);
                if (bracketStack.length === 0) {
                    issues.push(_makeIssue(
                        'punctuation',
                        'error',
                        uid,
                        targetMuid,
                        span.offset,
                        span.length,
                        `Extra closing bracket "${ch}".`,
                        { code: 'extra-bracket' },
                    ));
                    continue;
                }
                const top = bracketStack[bracketStack.length - 1];
                if (top.expectedClose === ch) {
                    bracketStack.pop();
                } else if (LINTER_BRACKET_FAMILY[top.char] === LINTER_BRACKET_FAMILY[ch]) {
                    reportedAsciiParenMix = reportedAsciiParenMix || top.char === '(' || ch === ')';
                    issues.push(_makeIssue(
                        'punctuation',
                        'error',
                        uid,
                        targetMuid,
                        span.offset,
                        span.length,
                        `Mixed full-width/half-width brackets: "${top.char}" and "${ch}".`,
                        { code: 'mixed-bracket' },
                    ));
                    bracketStack.pop();
                } else {
                    issues.push(_makeIssue(
                        'punctuation',
                        'error',
                        uid,
                        targetMuid,
                        span.offset,
                        span.length,
                        `Mismatched bracket: expected "${top.expectedClose}", found "${ch}".`,
                        { code: 'mismatched-bracket' },
                    ));
                }
                continue;
            }

            if (isCjk && ch === '"' && !reportedAsciiQuoteMix) {
                reportedAsciiQuoteMix = true;
                const span = _rawSpan(map, raw.length, i, i + 1);
                issues.push(_makeIssue(
                    'punctuation',
                    'warning',
                    uid,
                    targetMuid,
                    span.offset,
                    span.length,
                    'ASCII quote (") used in CJK translation; use full-width quotes.',
                    { code: 'ascii-quote-in-cjk' },
                ));
            }
        }

        while (bracketStack.length > 0) {
            const unclosed = bracketStack.pop();
            issues.push(_makeIssue(
                'punctuation',
                'error',
                uid,
                targetMuid,
                unclosed.offset,
                1,
                `Unclosed bracket "${unclosed.char}".`,
                { code: 'unclosed-bracket' },
            ));
        }

        if (isCjk && !reportedAsciiParenMix) {
            const asciiParenIndex = text.search(/[()]/);
            if (asciiParenIndex !== -1) {
                const span = _rawSpan(map, raw.length, asciiParenIndex, asciiParenIndex + 1);
                issues.push(_makeIssue(
                    'punctuation',
                    'warning',
                    uid,
                    targetMuid,
                    span.offset,
                    span.length,
                    `ASCII bracket "${text[asciiParenIndex]}" used in CJK translation; use full-width brackets ().`,
                    { code: 'ascii-bracket-in-cjk' },
                ));
            }
        }
    }

    flushUnclosedQuotes();
    return issues;
}

function checkWhitespaceAndPunctuation({ uids, parsedSources, parsedTargets, targetMuid, htmlData, isCjk, isThai = false, langCode = '' }) {
    const issues = [];

    for (const uid of uids) {
        const tgt = parsedTargets.get(uid);
        if (!tgt || !tgt.raw || !tgt.text.trim()) continue;
        const { raw, text, map } = tgt;

        const leadingMatch = /^[ \t\u00A0]+/.exec(raw);
        if (leadingMatch) {
            issues.push(_makeIssue(
                'whitespace',
                'warning',
                uid,
                targetMuid,
                0,
                leadingMatch[0].length,
                'Leading whitespace found.',
                { code: 'leading-whitespace' },
            ));
        }

        // Across Bilara (including CJK), a single trailing space is the standard segment joiner; 2+ spaces is excessive (Thai allows 2 for sentence breaks).
        const trailingMatch = isThai
            ? /(?:[ ]{3,}|[\t\u00A0]+)$/.exec(raw)
            : /(?:[ ]{2,}|[\t\u00A0]+)$/.exec(raw);
        if (trailingMatch) {
            issues.push(_makeIssue(
                'whitespace',
                'warning',
                uid,
                targetMuid,
                trailingMatch.index,
                trailingMatch[0].length,
                isThai ? 'Three or more trailing spaces or tabs in Thai segment.' : 'Multiple trailing spaces or tabs found.',
                { code: 'trailing-whitespace' },
            ));
        }

        const trimStartLen = text.length - text.trimStart().length;
        const trimEndLen = text.trimEnd().length;
        if (trimEndLen > trimStartLen) {
            const innerSlice = text.slice(trimStartLen, trimEndLen);
            const doubleSpaceMatch = (isThai ? / {3,}|\t+/ : / {2,}|\t+/).exec(innerSlice);
            if (doubleSpaceMatch) {
                const start = trimStartLen + doubleSpaceMatch.index;
                const span = _rawSpan(map, raw.length, start, start + doubleSpaceMatch[0].length);
                issues.push(_makeIssue(
                    'whitespace',
                    'warning',
                    uid,
                    targetMuid,
                    span.offset,
                    span.length,
                    isThai ? 'Three or more consecutive spaces or tabs inside Thai segment.' : 'Repeated spaces or tabs inside segment.',
                    { code: 'double-whitespace' },
                ));
            }
        }

        if (LINTER_NO_PERIOD_LANGS.has(langCode) || _isHeadingOrMetaSegment(uid, htmlData?.[uid])) continue;

        const src = parsedSources.get(uid);
        const srcTrimmed = src ? src.text.trim() : '';
        const tgtTrimmed = text.trim();
        const srcHasTerminal =
            srcTrimmed.length >= 2 &&
            /[.?!。！？]["”’'»)\]]*$/u.test(srcTrimmed) &&
            !/(?:\.\.\.|…)["”’'»)\]]*$/u.test(srcTrimmed);
        const tgtHasEnding = /[。！？；：…—.?!;:”’“‘»«」』"'》）)\]।॥။၊།។]$/u.test(tgtTrimmed);
        if (srcHasTerminal && !tgtHasEnding) {
            const endOffset = raw.trimEnd().length;
            issues.push(_makeIssue(
                'whitespace',
                'warning',
                uid,
                targetMuid,
                endOffset,
                0,
                'Source ends with sentence punctuation, but translation appears to be missing terminal punctuation.',
                { code: 'missing-terminal-punctuation' },
            ));
        }
    }

    return issues;
}

function checkLengthRatioAndResidue({ uids, parsedSources, parsedTargets, targetMuid, isCjk }) {
    const issues = [];

    for (const uid of uids) {
        const tgt = parsedTargets.get(uid);
        if (!tgt || !tgt.text.trim()) continue;
        const { raw, text, map } = tgt;

        const placeholderMatch = LINTER_PLACEHOLDER_RE.exec(text);
        if (placeholderMatch) {
            const span = _rawSpan(map, raw.length, placeholderMatch.index, placeholderMatch.index + placeholderMatch[0].length);
            issues.push(_makeIssue(
                'residue',
                'error',
                uid,
                targetMuid,
                span.offset,
                span.length,
                `Placeholder marker "${placeholderMatch[0]}" left in translation.`,
                { code: 'placeholder-residue' },
            ));
        }

        const src = parsedSources.get(uid);
        const srcPlain = src ? src.text.trim() : '';
        if (!srcPlain) continue;

        const srcWords = srcPlain
            .toLowerCase()
            .split(/[\s,.;:?!“”‘’"'()[\]—–-]+/)
            .map(w => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''))
            .filter(Boolean);
        const srcLongWordSet = new Set(srcWords.filter(w => w.length >= 4));
        const srcWordSet = new Set(srcWords.filter(w => w.length >= 3));

        if (isCjk) {
            const latinRe = /[A-Za-zāīūṁṃṅñṭḍṇḷĀĪŪṀṂṄÑṬḌṆḶ]+(?:-[A-Za-zāīūṁṃṅñṭḍṇḷĀĪŪṀṂṄÑṬḌṆḶ]+)*/g;
            let match;
            let firstSpan = null;
            const foundResidue = [];
            while ((match = latinRe.exec(text)) !== null) {
                const token = match[0];
                const normalized = token.toLowerCase();
                if (LINTER_PALI_DIACRITIC_RE.test(token) || (normalized.length >= 4 && srcLongWordSet.has(normalized))) {
                    if (!firstSpan) {
                        firstSpan = _rawSpan(map, raw.length, match.index, match.index + token.length);
                    }
                    if (!foundResidue.includes(token)) foundResidue.push(token);
                }
            }
            if (foundResidue.length > 0 && firstSpan) {
                issues.push(_makeIssue(
                    'residue',
                    'warning',
                    uid,
                    targetMuid,
                    firstSpan.offset,
                    firstSpan.length,
                    `Possible untranslated Pali term(s): ${foundResidue.slice(0, 3).join(', ')}.`,
                    { code: 'untranslated-pali' },
                ));
            }
        } else {
            const normalizeForCompare = s => s.toLowerCase().replace(/[^\p{L}\p{N}\s]+/gu, ' ').replace(/\s+/g, ' ').trim();
            const normSrc = normalizeForCompare(srcPlain);
            const normTgt = normalizeForCompare(text);
            if (normSrc.length >= 12 && normSrc === normTgt) {
                issues.push(_makeIssue(
                    'residue',
                    'warning',
                    uid,
                    targetMuid,
                    0,
                    raw.length,
                    'Translation is identical to the Pali source and may be untranslated.',
                    { code: 'untranslated-segment' },
                ));
            } else if (srcWordSet.size >= 3) {
                const wordRe = /[\p{L}\p{N}]+/gu;
                let match;
                let run = [];
                let bestRun = [];
                while ((match = wordRe.exec(text)) !== null) {
                    const token = match[0];
                    const lower = token.toLowerCase();
                    if (lower.length >= 3 && srcWordSet.has(lower) && !/^\d+$/.test(lower)) {
                        run.push({ token, index: match.index, length: token.length });
                        if (run.length > bestRun.length) bestRun = run.slice();
                    } else {
                        run = [];
                    }
                }
                if (bestRun.length >= 3) {
                    const span = _rawSpan(
                        map,
                        raw.length,
                        bestRun[0].index,
                        bestRun[bestRun.length - 1].index + bestRun[bestRun.length - 1].length,
                    );
                    issues.push(_makeIssue(
                        'residue',
                        'warning',
                        uid,
                        targetMuid,
                        span.offset,
                        span.length,
                        `Possible untranslated Pali phrase: ${bestRun.slice(0, 4).map(r => r.token).join(' ')}.`,
                        { code: 'untranslated-pali-run' },
                    ));
                }
            }
        }

        const srcLen = srcPlain.length;
        if (srcLen >= 40) {
            if (isCjk) {
                const tgtLen = text.replace(/\s+/g, '').length;
                if (tgtLen <= 3 || tgtLen / srcLen < 0.08) {
                    issues.push(_makeIssue(
                        'residue',
                        'warning',
                        uid,
                        targetMuid,
                        0,
                        raw.length,
                        `Translation appears unusually short (${tgtLen} CJK vs ${srcLen} source chars).`,
                        { code: 'length-too-short' },
                    ));
                } else if (tgtLen / srcLen > 2.5 && tgtLen - srcLen >= 40) {
                    issues.push(_makeIssue(
                        'residue',
                        'warning',
                        uid,
                        targetMuid,
                        0,
                        raw.length,
                        `Translation appears unusually long (${tgtLen} CJK vs ${srcLen} source chars).`,
                        { code: 'length-too-long' },
                    ));
                }
            } else {
                const tgtLen = text.trim().length;
                if (tgtLen / srcLen < 0.25) {
                    issues.push(_makeIssue(
                        'residue',
                        'warning',
                        uid,
                        targetMuid,
                        0,
                        raw.length,
                        `Translation appears unusually short (${tgtLen} vs ${srcLen} source chars).`,
                        { code: 'length-too-short' },
                    ));
                } else if (tgtLen / srcLen > 3.5 && tgtLen - srcLen >= 60) {
                    issues.push(_makeIssue(
                        'residue',
                        'warning',
                        uid,
                        targetMuid,
                        0,
                        raw.length,
                        `Translation appears unusually long (${tgtLen} vs ${srcLen} source chars).`,
                        { code: 'length-too-long' },
                    ));
                }
            }
        }
    }

    return issues;
}

function checkIntraSuttaConsistency({ uids, parsedSources, parsedTargets, targetMuid }) {
    const groupsBySource = new Map();

    for (const uid of uids) {
        const src = parsedSources.get(uid);
        const tgt = parsedTargets.get(uid);
        if (!src || !tgt) continue;

        const sourceKey = src.text.trim().replace(/\s+/g, ' ');
        if (!sourceKey || !/[\p{L}\p{N}]/u.test(sourceKey)) continue;
        if (!tgt.raw || !tgt.text.trim()) continue;

        if (!groupsBySource.has(sourceKey)) {
            groupsBySource.set(sourceKey, new Map());
        }
        const variantsMap = groupsBySource.get(sourceKey);
        const normalizedVariantKey = tgt.raw.trim();
        if (!variantsMap.has(normalizedVariantKey)) {
            variantsMap.set(normalizedVariantKey, {
                text: tgt.raw,
                uids: [],
            });
        }
        variantsMap.get(normalizedVariantKey).uids.push(uid);
    }

    const consistencyGroups = [];
    const issues = [];

    for (const [sourceText, variantsMap] of groupsBySource.entries()) {
        if (variantsMap.size < 2) continue;

        const variants = Array.from(variantsMap.values()).sort((a, b) => b.uids.length - a.uids.length);
        const totalOccurrences = variants.reduce((sum, v) => sum + v.uids.length, 0);
        const groupKey = sourceText;

        consistencyGroups.push({
            groupKey,
            sourceText,
            totalOccurrences,
            variants,
        });

        const anchorUid = variants[variants.length - 1].uids[0] || variants[0].uids[0];
        issues.push(_makeIssue(
            'consistency',
            'warning',
            anchorUid,
            targetMuid,
            0,
            0,
            `Identical source "${sourceText.length > 40 ? sourceText.slice(0, 40) + '...' : sourceText}" has ${variants.length} different translations (${totalOccurrences} occurrences).`,
            { code: 'intra-sutta-inconsistency', groupKey },
        ));
    }

    return { issues, consistencyGroups };
}

function _parseChineseNumber(token) {
    if (!token) return null;
    if (token === '两' || token === '兩') return 2;
    if (/^[零〇一二两兩三四五六七八九]+$/.test(token) && token.length > 1) {
        let val = 0;
        for (const ch of token) {
            val = val * 10 + CHINESE_NUM_DIGITS[ch];
        }
        return val;
    }

    let total = 0;
    let section = 0;
    let currentDigit = 0;
    let hasValue = false;

    for (const ch of token) {
        if (Object.hasOwn(CHINESE_NUM_DIGITS, ch)) {
            currentDigit = CHINESE_NUM_DIGITS[ch];
            hasValue = true;
        } else if (ch === '廿') {
            section += 20;
            currentDigit = 0;
            hasValue = true;
        } else if (ch === '卅') {
            section += 30;
            currentDigit = 0;
            hasValue = true;
        } else if (Object.hasOwn(CHINESE_NUM_UNITS, ch)) {
            const unit = CHINESE_NUM_UNITS[ch];
            hasValue = true;
            if (unit >= 10000) {
                section += currentDigit;
                if (section === 0) section = 1;
                total += section * unit;
                section = 0;
                currentDigit = 0;
            } else {
                const factor = currentDigit === 0 ? 1 : currentDigit;
                section += factor * unit;
                currentDigit = 0;
            }
        }
    }

    if (!hasValue) return null;
    return total + section + currentDigit;
}

function _extractSourceNumbers(plainSource, { includeWords = true } = {}) {
    const found = new Map();
    const maskedRanges = [];

    const digitRe = /\b(\d+(?:,\d{3})*)\b/g;
    let match;
    while ((match = digitRe.exec(plainSource)) !== null) {
        const value = Number(match[1].replace(/,/g, ''));
        if (Number.isFinite(value) && value >= 2) {
            if (!found.has(value)) {
                found.set(value, { value, token: match[1], index: match.index, length: match[1].length });
            }
            maskedRanges.push([match.index, match.index + match[0].length]);
        }
    }

    if (!includeWords) {
        return Array.from(found.values());
    }

    const wordRe = /[\p{L}]+(?:[-’'][\p{L}]+)*/gu;
    while ((match = wordRe.exec(plainSource)) !== null) {
        const wordStart = match.index;
        const wordEnd = wordStart + match[0].length;
        if (maskedRanges.some(([s, e]) => wordStart >= s && wordEnd <= e)) continue;

        const rawWord = match[0];
        const lower = rawWord.toLowerCase().replace(/[’']/g, '');
        let matchedValue = null;

        for (const [pattern, value] of PALI_COMPOUND_NUMBER_RULES) {
            if (pattern.test(lower)) {
                matchedValue = value;
                break;
            }
        }
        if (matchedValue === null) {
            for (const [pattern, value] of PALI_SMALL_NUMBER_RULES) {
                if (pattern.test(lower)) {
                    matchedValue = value;
                    break;
                }
            }
        }

        if (matchedValue !== null && !found.has(matchedValue)) {
            found.set(matchedValue, {
                value: matchedValue,
                token: rawWord,
                index: wordStart,
                length: rawWord.length,
            });
        }
    }

    return Array.from(found.values());
}

function _normalizeUnicodeDigits(text) {
    return String(text ?? '').replace(/[０-９๐-๙໐-໙၀-၉०-९૦-૯០-៩]/g, ch => {
        const cp = ch.codePointAt(0);
        for (const zero of [0xFF10, 0x0E50, 0x0ED0, 0x1040, 0x0966, 0x0AE6, 0x17E0]) {
            if (cp >= zero && cp <= zero + 9) return String(cp - zero);
        }
        return ch;
    });
}

function _extractTargetNumbers(plainTarget) {
    const numbers = new Set();
    const normalizedTarget = _normalizeUnicodeDigits(plainTarget);

    const digitRe = /\b(\d+(?:,\d{3})*)\b/g;
    let match;
    while ((match = digitRe.exec(normalizedTarget)) !== null) {
        const value = Number(match[1].replace(/,/g, ''));
        if (Number.isFinite(value) && value >= 2) {
            numbers.add(value);
        }
    }

    const zhNumRe = /[零〇一二两兩三四五六七八九十百千万萬亿億廿卅]+/g;
    while ((match = zhNumRe.exec(normalizedTarget)) !== null) {
        const parsed = _parseChineseNumber(match[0]);
        if (parsed !== null && parsed >= 2) {
            numbers.add(parsed);
        }
    }

    const tokenRe = /[A-Za-z]+(?:-[A-Za-z]+)*/g;
    const words = [];
    while ((match = tokenRe.exec(normalizedTarget)) !== null) {
        const parts = match[0].toLowerCase().split('-');
        for (const p of parts) words.push(p);
    }

    let total = 0;
    let current = 0;
    let active = false;
    const flushEnglish = () => {
        if (active) {
            const combined = total + current;
            if (combined >= 2) numbers.add(combined);
        }
        total = 0;
        current = 0;
        active = false;
    };

    for (const w of words) {
        if (Object.hasOwn(ENGLISH_NUMBER_WORDS, w)) {
            current += ENGLISH_NUMBER_WORDS[w];
            active = true;
        } else if (Object.hasOwn(ENGLISH_SCALES, w)) {
            const scale = ENGLISH_SCALES[w];
            active = true;
            if (scale >= 1000) {
                current = (current === 0 ? 1 : current) * scale;
                total += current;
                current = 0;
            } else {
                current = (current === 0 ? 1 : current) * scale;
            }
        } else if (w === 'and' && active) {
            continue;
        } else {
            flushEnglish();
        }
    }
    flushEnglish();

    return numbers;
}

function checkNumberConsistency({ uids, parsedSources, parsedTargets, targetMuid, htmlData, langCode = '' }) {
    const issues = [];
    const includeWords = !langCode || LINTER_NUMBER_WORD_LANGS.has(langCode);

    for (const uid of uids) {
        if (_isHeadingOrMetaSegment(uid, htmlData?.[uid])) continue;
        const src = parsedSources.get(uid);
        const tgt = parsedTargets.get(uid);
        if (!src || !tgt || !tgt.text.trim()) continue;

        const sourceNumbers = _extractSourceNumbers(src.text, { includeWords });
        if (sourceNumbers.length === 0) continue;

        const targetNumbers = _extractTargetNumbers(tgt.text);
        const missing = sourceNumbers.filter(item => !targetNumbers.has(item.value));
        if (missing.length > 0) {
            const expectedText = missing.map(m => `${m.value} (${m.token})`).join(', ');
            const foundList = Array.from(targetNumbers).sort((a, b) => a - b);
            const foundHint = foundList.length > 0 ? ` (translation numbers: ${foundList.join(', ')})` : '';
            issues.push(_makeIssue(
                'numbers',
                'warning',
                uid,
                targetMuid,
                0,
                tgt.raw.length,
                `Source contains number(s) ${expectedText} not found in translation${foundHint}.`,
                { code: 'missing-or-mismatched-number' },
            ));
        }
    }

    return issues;
}

function lintTranslationSegments({
    uids = [],
    sourceData = {},
    targetData = {},
    targetMuid = '',
    sourceMuid = '',
    htmlData = null,
} = {}) {
    const segmentUids = Array.isArray(uids) && uids.length > 0
        ? uids
        : Object.keys(sourceData || {});

    const parsedSources = new Map();
    const parsedTargets = new Map();
    let checkedSegments = 0;

    for (const uid of segmentUids) {
        const rawSource = typeof sourceData?.[uid] === 'string' ? sourceData[uid] : '';
        const rawTarget = typeof targetData?.[uid] === 'string' ? targetData[uid] : '';
        const srcParsed = _stripInlineTagsWithMap(rawSource);
        const tgtParsed = _stripInlineTagsWithMap(rawTarget);
        parsedSources.set(uid, { raw: rawSource, ...srcParsed });
        parsedTargets.set(uid, { raw: rawTarget, ...tgtParsed });
        if (tgtParsed.text.trim()) {
            checkedSegments++;
        }
    }

    const langCode = _getLinterLangCode(targetMuid);
    const isCjk = LINTER_CJK_LANGS.has(langCode);
    const isThai = langCode === 'th';

    const punctuationIssues = checkPairedPunctuation({
        uids: segmentUids,
        parsedTargets,
        targetMuid,
        htmlData,
        isCjk,
        langCode,
    });
    const whitespaceIssues = checkWhitespaceAndPunctuation({
        uids: segmentUids,
        parsedSources,
        parsedTargets,
        targetMuid,
        htmlData,
        isCjk,
        isThai,
        langCode,
    });
    const residueIssues = checkLengthRatioAndResidue({
        uids: segmentUids,
        parsedSources,
        parsedTargets,
        targetMuid,
        isCjk,
    });
    const consistencyResult = checkIntraSuttaConsistency({
        uids: segmentUids,
        parsedSources,
        parsedTargets,
        targetMuid,
    });
    const numberIssues = checkNumberConsistency({
        uids: segmentUids,
        parsedSources,
        parsedTargets,
        targetMuid,
        htmlData,
        langCode,
    });

    const issues = [
        ...punctuationIssues,
        ...whitespaceIssues,
        ...residueIssues,
        ...consistencyResult.issues,
        ...numberIssues,
    ];

    const byRule = {
        punctuation: punctuationIssues.length,
        whitespace: whitespaceIssues.length,
        residue: residueIssues.length,
        consistency: consistencyResult.issues.length,
        numbers: numberIssues.length,
    };
    const errors = issues.filter(i => i.severity === 'error').length;
    const warnings = issues.length - errors;

    return {
        targetMuid,
        sourceMuid,
        checkedSegments,
        issues,
        consistencyGroups: consistencyResult.consistencyGroups,
        summary: {
            total: issues.length,
            errors,
            warnings,
            byRule,
        },
    };
}
