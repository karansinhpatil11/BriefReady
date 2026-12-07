/**
 * BriefReady — Deterministic Browser-Side Rule Engine
 * Pure, assumption-free extraction and classification.
 * Every Confirmed and Unclear item quotes an exact phrase from the pasted request.
 * Unresolved items remain "To be confirmed" — never silently guessed.
 */
(function (root) {
  'use strict';

  function getDefaultRules() {
    if (typeof module !== 'undefined' && module.exports) {
      return require('./rules.js');
    }
    return root.BriefReadyRules;
  }

  function escapeRegex(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  /**
   * Find all case-insensitive matches of a regex in text, returning { phrase, start, end }.
   */
  function findAllMatches(text, regex) {
    const flags = regex.flags.includes('g') ? regex.flags : regex.flags + 'g';
    const re = new RegExp(regex.source, flags);
    const results = [];
    let match;
    while ((match = re.exec(text)) !== null) {
      if (match[0].length === 0) {
        re.lastIndex += 1;
        continue;
      }
      results.push({
        phrase: match[0],
        start: match.index,
        end: match.index + match[0].length,
      });
    }
    return results;
  }

  function dedupeQuotes(quotes) {
    const seen = new Set();
    const out = [];
    for (const q of quotes) {
      const key = `${q.start}:${q.end}:${q.kind || ''}`;
      if (!seen.has(key)) {
        seen.add(key);
        out.push(q);
      }
    }
    return out.sort((a, b) => a.start - b.start);
  }

  /**
   * Match all enabled vague terms (default + team-customized).
   */
  function findVagueTerms(text, vagueRules) {
    const findings = [];
    for (const rule of vagueRules) {
      if (!rule || rule.enabled === false || !rule.term || !rule.term.trim()) continue;
      const term = rule.term.trim();
      const escaped = escapeRegex(term);
      // Handle terms ending with punctuation (e.g. "etc.") without requiring trailing \b
      const startsWord = /^\w/.test(term);
      const endsWord = /\w$/.test(term);
      const prefix = startsWord ? '\\b' : '';
      const suffix = endsWord ? '\\b' : '(?=\\s|$|[,;!?)"\'])';
      const re = new RegExp(`${prefix}${escaped}${suffix}`, 'gi');
      const matches = findAllMatches(text, re);
      for (const m of matches) {
        findings.push({
          ruleId: rule.id,
          term: rule.term,
          phrase: m.phrase,
          start: m.start,
          end: m.end,
          category: rule.category || 'Custom Vague Term',
          reason: rule.reason || `“${m.phrase}” is ambiguous and needs concrete details before work starts.`,
          question: rule.question || `Could you clarify what you specifically need where you wrote “${m.phrase}”?`,
          priority: rule.priority === 'next' ? 'next' : 'first',
        });
      }
    }
    return findings.sort((a, b) => a.start - b.start);
  }

  // --- Extraction Rule Definitions ---

  function extractDeliverable(text, vagueFindings) {
    const specificPatterns = [
      /\b(?:e-?commerce\s+(?:store|site|website|platform)|online\s+(?:store|shop)|web\s*app(?:lication)?|saas\s+(?:app|platform|landing\s+page)|dashboard|booking\s+(?:system|platform|portal|website)|portfolio\s+(?:website|site)|brochure\s+(?:website|site)|company\s+(?:website|site)|business\s+(?:website|site)|clinic\s+website|restaurant\s+website|blog\s+(?:site|website)|membership\s+(?:site|portal)|redesign\s+(?:of\s+)?(?:our|the)\s+(?:website|site|app)|mobile\s+app)\b/gi,
      /\b(?:website|web\s+site|landing\s+page|site)\s+for\s+(?:our|my|a|an|the)?\s*[a-z0-9&'’\-]+(?:\s+[a-z0-9&'’\-]+){0,4}/gi,
    ];

    const specificMatches = [];
    for (const pat of specificPatterns) {
      specificMatches.push(...findAllMatches(text, pat));
    }

    const landingMatches = findAllMatches(text, /\blanding\s+page\b/gi);
    const genericMatches = findAllMatches(text, /\b(?:website|web\s*site|site|app|project)\b/gi);
    const scopeVague = vagueFindings.filter((v) =>
      ['vague-simple', 'vague-basic', 'vague-standard', 'vague-something-like'].includes(v.ruleId)
    );

    if (specificMatches.length > 0) {
      const quotes = dedupeQuotes(specificMatches.map((m) => ({ ...m, kind: 'confirmed' })));
      if (scopeVague.length > 0) {
        return {
          status: 'Unclear',
          summary: `${quotes[0].phrase} (scope boundary to be confirmed)`,
          quotes: dedupeQuotes([
            ...quotes,
            ...scopeVague.map((v) => ({ phrase: v.phrase, start: v.start, end: v.end, kind: 'unclear' })),
          ]),
          reason: `Identifies “${quotes[0].phrase}”, but uses vague scope wording (${scopeVague.map((v) => `“${v.phrase}”`).join(', ')}).`,
          question: scopeVague[0].question,
          confirmedItems: [],
        };
      }
      return {
        status: 'Confirmed',
        summary: quotes.map((q) => q.phrase).join('; '),
        quotes,
        reason: `Explicit deliverable stated: ${quotes.map((q) => `“${q.phrase}”`).join(', ')}.`,
        question: null,
        confirmedItems: quotes.map((q) => `Deliverable: ${q.phrase}`),
      };
    }

    if (landingMatches.length > 0) {
      const quotes = landingMatches.map((m) => ({ ...m, kind: 'confirmed' }));
      return {
        status: 'Confirmed',
        summary: quotes.map((q) => q.phrase).join('; '),
        quotes,
        reason: `Explicit deliverable stated: “${quotes[0].phrase}”.`,
        question: null,
        confirmedItems: [`Deliverable: ${quotes[0].phrase}`],
      };
    }

    if (genericMatches.length > 0) {
      const quotes = genericMatches.slice(0, 2).map((m) => ({ ...m, kind: 'unclear' }));
      return {
        status: 'Unclear',
        summary: 'To be confirmed',
        quotes,
        reason: `Mentions “${quotes[0].phrase}”, without stating the business type, purpose, or type of site/app.`,
        question: 'What kind of business or goal is this website for, and what should a visitor do there?',
        confirmedItems: [],
      };
    }

    return {
      status: 'Missing',
      summary: 'To be confirmed',
      quotes: [],
      reason: 'No clear project type, business purpose, or primary deliverable was stated.',
      question: 'What are we building (e.g., business site, online store, landing page), and what is its main goal?',
      confirmedItems: [],
    };
  }

  function extractPages(text, vagueFindings) {
    const pageNamesPattern = /\b(?:home(?:\s+page)?|about(?:\s+us)?|services?|products?|shop|store|contact(?:\s+us)?|pricing|faq|faqs|blog|portfolio|gallery|testimonials?|reviews?|careers?|login|sign[\s-]?up|checkout|cart|booking|reservations?|menu|team|doctors?|projects?|events?|courses?|classes?|locations?|branches?|catalog(?:ue)?|dashboard|profile|settings|support|case\s+studies|privacy\s+policy|terms(?:\s+of\s+service)?|hero\s+section|footer|features?\s+section)\b/gi;
    const namedPages = findAllMatches(text, pageNamesPattern);

    const pageCountPattern = /\b(?:\d+\s*[-–]?\s*pages?|\d+\s+to\s+\d+\s+pages?|one[\s-]?page|single[\s-]?page|multi[\s-]?page|a\s+few\s+pages|some\s+pages|several\s+pages)\b/gi;
    const countMatches = findAllMatches(text, pageCountPattern);

    const openEndedVague = vagueFindings.filter((v) =>
      ['vague-etc', 'vague-and-so-on', 'vague-and-more', 'vague-a-few', 'vague-some', 'vague-several'].includes(v.ruleId)
    );

    const isSinglePage = countMatches.some((m) => /one[\s-]?page|single[\s-]?page/i.test(m.phrase)) || /\blanding\s+page\b/i.test(text);

    // Filter out false positive "about" when used prepositionally like "about 5 days" or "tell me about"
    const filteredNamedPages = namedPages.filter((m) => {
      if (/^about$/i.test(m.phrase)) {
        const before = text.slice(Math.max(0, m.start - 18), m.start);
        const after = text.slice(m.end, Math.min(text.length, m.end + 18));
        if (/\b(?:talk|tell|ask|know|learn|details?|info(?:rmation)?)\s+$/i.test(before)) return false;
        if (/^\s+\d+/i.test(after)) return false;
      }
      return true;
    });

    const uniqueNamedLabels = Array.from(new Set(filteredNamedPages.map((m) => m.phrase.toLowerCase())));

    if (uniqueNamedLabels.length >= 2) {
      // Check if they also wrote "etc." right near a page list or vague open-ended marker
      const hasOpenList = /\b(?:etc\.?|and\s+so\s+on|and\s+more)\b/i.test(text);
      const quotes = dedupeQuotes([
        ...filteredNamedPages.map((m) => ({ ...m, kind: hasOpenList ? 'unclear' : 'confirmed' })),
        ...countMatches.map((m) => ({ ...m, kind: 'confirmed' })),
      ]);

      if (hasOpenList) {
        const etcVague = openEndedVague[0];
        return {
          status: 'Unclear',
          summary: `${filteredNamedPages.map((m) => m.phrase).join(', ')} (+ unlisted items — To be confirmed)`,
          quotes: dedupeQuotes([
            ...quotes,
            ...(etcVague ? [{ phrase: etcVague.phrase, start: etcVague.start, end: etcVague.end, kind: 'unclear' }] : []),
          ]),
          reason: `Lists some pages (${filteredNamedPages.map((m) => `“${m.phrase}”`).join(', ')}), but leaves the full list open-ended.`,
          question: 'Could you confirm the complete, final list of pages so nothing is left under “etc.”?',
          confirmedItems: filteredNamedPages.map((m) => `Page/section: ${m.phrase}`),
        };
      }

      return {
        status: 'Confirmed',
        summary: filteredNamedPages.map((m) => m.phrase).join(', '),
        quotes,
        reason: `Specific pages/sections listed: ${filteredNamedPages.map((m) => `“${m.phrase}”`).join(', ')}.`,
        question: null,
        confirmedItems: filteredNamedPages.map((m) => `Page: ${m.phrase}`),
      };
    }

    // Round 3 improvement: Partial detail detection (page count without page list, or single-page without sections)
    if (countMatches.length > 0) {
      const q = countMatches[0];
      if (isSinglePage && filteredNamedPages.length >= 1) {
        return {
          status: 'Confirmed',
          summary: `${q.phrase} (${filteredNamedPages.map((m) => m.phrase).join(', ')})`,
          quotes: dedupeQuotes([{ ...q, kind: 'confirmed' }, ...filteredNamedPages.map((m) => ({ ...m, kind: 'confirmed' }))]),
          reason: `Single-page layout stated (“${q.phrase}”) with named sections.`,
          question: null,
          confirmedItems: [`Single-page layout (${filteredNamedPages.map((m) => m.phrase).join(', ')})`],
        };
      }
      return {
        status: 'Unclear',
        summary: `${q.phrase} — exact page names To be confirmed`,
        quotes: [{ ...q, kind: 'unclear' }],
        reason: `Partial detail: states “${q.phrase}”, without listing which exact pages or sections are included.`,
        question: `You mentioned “${q.phrase}”—which exact pages or sections should be included?`,
        confirmedItems: [],
      };
    }

    if (/\blanding\s+page\b/i.test(text)) {
      const m = findAllMatches(text, /\blanding\s+page\b/gi)[0];
      return {
        status: 'Unclear',
        summary: 'Landing page (sections To be confirmed)',
        quotes: [{ ...m, kind: 'unclear' }],
        reason: 'Partial detail: requests a “landing page”, without listing the sections it needs.',
        question: 'Which sections should appear on the landing page (for example: Hero, Features, Pricing, Testimonials, Contact)?',
        confirmedItems: [],
      };
    }

    if (filteredNamedPages.length === 1) {
      const m = filteredNamedPages[0];
      return {
        status: 'Unclear',
        summary: `${m.phrase} (full page list To be confirmed)`,
        quotes: [{ ...m, kind: 'unclear' }],
        reason: `Only one page/section (“${m.phrase}”) is mentioned; the rest of the site structure is unstated.`,
        question: `Besides “${m.phrase}”, what other pages or sections does the site need?`,
        confirmedItems: [`Page: ${m.phrase}`],
      };
    }

    return {
      status: 'Missing',
      summary: 'To be confirmed',
      quotes: [],
      reason: 'No pages, screens, or page sections were listed.',
      question: 'Which exact pages or sections do you need (for example: Home, About, Services, Contact)?',
      confirmedItems: [],
    };
  }

  function extractFeatures(text, vagueFindings) {
    const featurePatterns = [
      /\b(?:contact\s+form|lead\s+(?:capture\s+)?form|enquiry\s+form|inquiry\s+form|online\s+(?:appointment\s+|table\s+)?booking(?:\s+form)?|appointment\s+(?:booking|scheduling)|table\s+booking|booking\s+calendar|calendar\s+integration|payment\s+(?:gateway|integration|processing)|stripe|razorpay|paypal|shopping\s+cart|cart|checkout|user\s+(?:login|accounts?|registration|authentication)|login|search(?:\s+bar)?|filter(?:ing)?|cms|admin\s+(?:panel|dashboard)|newsletter(?:\s+signup)?|email\s+(?:notifications?|integration)|push\s+notifications?|whatsapp\s+(?:chat\s+)?button|live\s+chat|google\s+maps?|analytics|seo\s+setup|multilingual|multi-language|dark\s+mode|blog\s+(?:system|posts?)|file\s+upload|api\s+integration|social\s+media\s+links?|downloadable\s+pdf|live\s+order\s+tracking|order\s+tracking|wishlist|coupons?|invoicing)\b/gi,
    ];

    const matches = [];
    for (const pat of featurePatterns) {
      matches.push(...findAllMatches(text, pat));
    }
    const quotes = dedupeQuotes(matches.map((m) => ({ ...m, kind: 'confirmed' })));

    const tentativeNearby = quotes.filter((q) => {
      const prefix = text.slice(Math.max(0, q.start - 20), q.start);
      return /\b(?:maybe|probably|possibly|ideally|optionally)\s+$/i.test(prefix);
    });
    const hasEtc = /\b(?:etc\.?|and\s+so\s+on|and\s+more)\b/i.test(text);
    const vagueFeature = findAllMatches(text, /\b(?:basic|standard|usual|full)\s+(?:features?|functionality)\b/gi);

    if (quotes.length > 0) {
      const confirmedOnly = quotes.filter((q) => !tentativeNearby.includes(q));
      if (tentativeNearby.length > 0 || hasEtc || vagueFeature.length > 0) {
        const unclearQuotes = dedupeQuotes([
          ...quotes.map((q) => ({ ...q, kind: tentativeNearby.includes(q) ? 'unclear' : 'confirmed' })),
          ...vagueFeature.map((m) => ({ ...m, kind: 'unclear' })),
        ]);
        const reasons = [];
        if (tentativeNearby.length > 0) reasons.push(`marks ${tentativeNearby.map((q) => `“${q.phrase}”`).join(', ')} as tentative`);
        if (hasEtc) reasons.push('uses open-ended wording (“etc.” / “and more”)');
        if (vagueFeature.length > 0) reasons.push(`uses vague label “${vagueFeature[0].phrase}”`);

        return {
          status: 'Unclear',
          summary: confirmedOnly.length > 0
            ? `${confirmedOnly.map((q) => q.phrase).join(', ')} (optional/remaining features To be confirmed)`
            : 'To be confirmed',
          quotes: unclearQuotes,
          reason: `Features partially stated, but ${reasons.join(' and ')}.`,
          question: tentativeNearby.length > 0
            ? `Should “${tentativeNearby[0].phrase}” be included in version 1, and are any other features missing from your list?`
            : 'Could you confirm the complete list of features required for launch (without “etc.”)?',
          confirmedItems: confirmedOnly.map((q) => `Feature: ${q.phrase}`),
        };
      }

      return {
        status: 'Confirmed',
        summary: quotes.map((q) => q.phrase).join(', '),
        quotes,
        reason: `Explicit features stated: ${quotes.map((q) => `“${q.phrase}”`).join(', ')}.`,
        question: null,
        confirmedItems: quotes.map((q) => `Feature: ${q.phrase}`),
      };
    }

    if (vagueFeature.length > 0) {
      return {
        status: 'Unclear',
        summary: 'To be confirmed',
        quotes: vagueFeature.map((m) => ({ ...m, kind: 'unclear' })),
        reason: `Mentions “${vagueFeature[0].phrase}” without naming what the site actually needs to do.`,
        question: 'Which specific interactive features do you need (such as a contact form, booking, payments, or CMS)?',
        confirmedItems: [],
      };
    }

    return {
      status: 'Missing',
      summary: 'To be confirmed',
      quotes: [],
      reason: 'No interactive features, forms, or integrations were specified.',
      question: 'What must the site do functionally (e.g., contact form, booking calendar, payments, blog, search)?',
      confirmedItems: [],
    };
  }

  function extractTimeline(text, vagueFindings) {
    const months = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
    const specificDatePatterns = [
      new RegExp(`\\b\\d{1,2}(?:st|nd|rd|th)?\\s+${months}(?:\\s*,?\\s*\\d{4})?\\b`, 'gi'),
      new RegExp(`\\b${months}\\s+\\d{1,2}(?:st|nd|rd|th)?(?:\\s*,?\\s*\\d{4})?\\b`, 'gi'),
      /\b\d{4}-\d{2}-\d{2}\b/g,
      /\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/g,
      new RegExp(`\\b(?:by|before|end\\s+of|mid[-\\s]?|early|late)\\s+${months}(?:\\s+\\d{4})?\\b`, 'gi'),
      /\b(?:within|in)\s+\d+\s+(?:days?|weeks?|months?)\b/gi,
      /\b\d+[-\s](?:day|week|month)\s+(?:turnaround|timeline|deadline)\b/gi,
      /\b(?:timeline|deadline|delivery|turnaround)\s*:?\s*\d+\s+(?:days?|weeks?|months?)\b/gi,
      /\b\d+\s+(?:days?|weeks?|months?)\s+(?:from\s+(?:start|now|today)|timeline|delivery)\b/gi,
      /\bby\s+(?:this\s+|next\s+)?(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/gi,
    ];

    const specificMatches = [];
    for (const pat of specificDatePatterns) {
      specificMatches.push(...findAllMatches(text, pat));
    }

    // Filter out non-deadline asset dates? Keep any explicit launch/deadline/date phrases; check vague timeline terms too
    const vagueTimeline = vagueFindings.filter((v) => v.category === 'Timeline');
    const partialTimeline = findAllMatches(
      text,
      /\b(?:next\s+(?:week|month)|this\s+(?:week|month)|end\s+of\s+(?:the\s+)?(?:week|month)|few\s+(?:days|weeks)|couple\s+of\s+weeks|flexible\s+timeline)\b/gi
    );

    if (specificMatches.length > 0) {
      // Check if sentence is about content delivery vs project launch; still quote it
      const quotes = dedupeQuotes(specificMatches.map((m) => ({ ...m, kind: 'confirmed' })));
      if (vagueTimeline.length > 0) {
        return {
          status: 'Unclear',
          summary: `${quotes.map((q) => q.phrase).join('; ')} (confirm exact launch priority)`,
          quotes: dedupeQuotes([
            ...quotes,
            ...vagueTimeline.map((v) => ({ phrase: v.phrase, start: v.start, end: v.end, kind: 'unclear' })),
          ]),
          reason: `Includes date/duration (${quotes[0].phrase}) alongside vague timing (“${vagueTimeline[0].phrase}”).`,
          question: `You mentioned both “${quotes[0].phrase}” and “${vagueTimeline[0].phrase}”—what is the firm launch date?`,
          confirmedItems: [],
        };
      }
      return {
        status: 'Confirmed',
        summary: quotes.map((q) => q.phrase).join('; '),
        quotes,
        reason: `Explicit timeline/date stated: ${quotes.map((q) => `“${q.phrase}”`).join(', ')}.`,
        question: null,
        confirmedItems: quotes.map((q) => `Timeline: ${q.phrase}`),
      };
    }

    if (vagueTimeline.length > 0 || partialTimeline.length > 0) {
      const combined = dedupeQuotes([
        ...vagueTimeline.map((v) => ({ phrase: v.phrase, start: v.start, end: v.end, kind: 'unclear' })),
        ...partialTimeline.map((m) => ({ ...m, kind: 'unclear' })),
      ]);
      return {
        status: 'Unclear',
        summary: 'To be confirmed',
        quotes: combined,
        reason: `Uses imprecise timing (${combined.map((q) => `“${q.phrase}”`).join(', ')}) instead of a calendar date.`,
        question: `Instead of “${combined[0].phrase}”, what exact target date do you need this live?`,
        confirmedItems: [],
      };
    }

    return {
      status: 'Missing',
      summary: 'To be confirmed',
      quotes: [],
      reason: 'No launch date, deadline, or duration was mentioned.',
      question: 'When do you need this live, and is there a fixed deadline?',
      confirmedItems: [],
    };
  }

  function extractBudget(text, vagueFindings) {
    const budgetPatterns = [
      /(?:[$€£₹]\s*\d[\d,]*(?:\.\d{1,2})?(?:\s*[kKmM])?(?:\s*[-–to]+\s*[$€£₹]?\s*\d[\d,]*(?:\.\d{1,2})?(?:\s*[kKmM])?)?)/g,
      /\b(?:USD|INR|EUR|GBP|Rs\.?)\s*\d[\d,]*(?:\s*[kKmM])?(?:\s*[-–to]+\s*(?:USD|INR|EUR|GBP|Rs\.?)?\s*\d[\d,]*(?:\s*[kKmM])?)?\b/gi,
      /\b(?:budget(?:\s+is|\s+of|\s+around|\s+under)?\s*:?\s*\d[\d,]*(?:\s*[kKmM])?)\b/gi,
    ];

    const matches = [];
    for (const pat of budgetPatterns) {
      matches.push(...findAllMatches(text, pat));
    }

    const vagueBudget = vagueFindings.filter((v) => v.category === 'Budget');
    const partialBudget = findAllMatches(
      text,
      /\b(?:tight\s+budget|limited\s+budget|small\s+budget|quote\s+(?:please|needed)|how\s+much\s+(?:will|would)|flexible\s+budget|around\s+\d+\s*[kKmM])\b/gi
    );

    if (matches.length > 0) {
      const quotes = dedupeQuotes(matches.map((m) => ({ ...m, kind: 'confirmed' })));
      const ambiguous = quotes.some((q) => {
        const before = text.slice(Math.max(0, q.start - 16), q.start);
        return /\b(?:around|under|approx(?:imately)?|roughly|about|maybe|up\s+to)\b/i.test(q.phrase + ' ' + before) ||
          (/\b\d+k\b/i.test(q.phrase) && !/[$€£₹]|USD|INR|EUR|GBP|Rs/i.test(q.phrase));
      });

      if (ambiguous) {
        return {
          status: 'Unclear',
          summary: `${quotes[0].phrase} (currency/upper limit To be confirmed)`,
          quotes: quotes.map((q) => ({ ...q, kind: 'unclear' })),
          reason: `Partial budget stated (“${quotes[0].phrase}”), without clarifying exact currency or firm ceiling.`,
          question: `For “${quotes[0].phrase}”, could you confirm the currency and whether that is a fixed budget or a rough range?`,
          confirmedItems: [],
        };
      }

      return {
        status: 'Confirmed',
        summary: quotes.map((q) => q.phrase).join('; '),
        quotes,
        reason: `Explicit budget stated: ${quotes.map((q) => `“${q.phrase}”`).join(', ')}.`,
        question: null,
        confirmedItems: quotes.map((q) => `Budget: ${q.phrase}`),
      };
    }

    if (vagueBudget.length > 0 || partialBudget.length > 0) {
      const combined = dedupeQuotes([
        ...vagueBudget.map((v) => ({ phrase: v.phrase, start: v.start, end: v.end, kind: 'unclear' })),
        ...partialBudget.map((m) => ({ ...m, kind: 'unclear' })),
      ]);
      return {
        status: 'Unclear',
        summary: 'To be confirmed',
        quotes: combined,
        reason: `Mentions cost subjectively (${combined.map((q) => `“${q.phrase}”`).join(', ')}) without a numeric range.`,
        question: 'What budget range are you comfortable working within for this project?',
        confirmedItems: [],
      };
    }

    return {
      status: 'Missing',
      summary: 'To be confirmed',
      quotes: [],
      reason: 'No budget, price range, or pricing model was mentioned.',
      question: 'What budget range are you working within for this project?',
      confirmedItems: [],
    };
  }

  function extractConstraints(text, vagueFindings) {
    const constraintPatterns = [
      /\b(?:WordPress|Webflow|Shopify|Wix|Squarespace|Framer|React|Next\.js|HTML\/CSS\/JS|static\s+site|Tailwind)\b/gi,
      /\b(?:mobile[-\s]?responsive|responsive(?:\s+design)?|mobile[-\s]?first|WCAG|accessible|accessibility|brand\s+(?:kit|colors?|guidelines?)|existing\s+[a-z/\s]{0,20}brand\s+kit|Figma\s+(?:file|design)|navy\/teal)\b/gi,
    ];
    const matches = [];
    for (const pat of constraintPatterns) {
      matches.push(...findAllMatches(text, pat));
    }

    const styleVague = vagueFindings.filter((v) => v.category === 'Style & Design' || v.category === 'Usability');

    if (matches.length > 0) {
      const quotes = dedupeQuotes(matches.map((m) => ({ ...m, kind: 'confirmed' })));
      if (styleVague.length > 0) {
        return {
          status: 'Unclear',
          summary: `${quotes.map((q) => q.phrase).join(', ')} (subjective style terms need references)`,
          quotes: dedupeQuotes([
            ...quotes,
            ...styleVague.map((v) => ({ phrase: v.phrase, start: v.start, end: v.end, kind: 'unclear' })),
          ]),
          reason: `States concrete constraints (${quotes.map((q) => `“${q.phrase}”`).join(', ')}), but pairs them with vague style terms (${styleVague.map((v) => `“${v.phrase}”`).join(', ')}).`,
          question: styleVague[0].question,
          confirmedItems: quotes.map((q) => `Constraint: ${q.phrase}`),
        };
      }
      return {
        status: 'Confirmed',
        summary: quotes.map((q) => q.phrase).join(', '),
        quotes,
        reason: `Explicit technical or design constraints stated: ${quotes.map((q) => `“${q.phrase}”`).join(', ')}.`,
        question: null,
        confirmedItems: quotes.map((q) => `Constraint: ${q.phrase}`),
      };
    }

    if (styleVague.length > 0) {
      const quotes = dedupeQuotes(styleVague.map((v) => ({ phrase: v.phrase, start: v.start, end: v.end, kind: 'unclear' })));
      return {
        status: 'Unclear',
        summary: 'To be confirmed',
        quotes,
        reason: `Only subjective design words (${quotes.map((q) => `“${q.phrase}”`).join(', ')}) are given, with no platform or brand specifications.`,
        question: styleVague[0].question,
        confirmedItems: [],
      };
    }

    return {
      status: 'Missing',
      summary: 'To be confirmed',
      quotes: [],
      reason: 'No platform preference, brand guidelines, or technical constraints were specified.',
      question: 'Do you prefer a specific platform (e.g., WordPress, Shopify, custom static site) or have brand guidelines to follow?',
      confirmedItems: [],
    };
  }

  function extractContent(text) {
    const clearPatterns = [
      /\b(?:we|I|client)\s+(?:will\s+|can\s+|have\s+)?(?:provide|supply|send|share)\s+(?:all\s+)?(?:the\s+)?(?:written\s+)?(?:text|copy|content|photos?|images?|logo|assets?)[^.!\n]*/gi,
      /\b(?:copywriting|content\s+writing)\s+(?:needed|required|included)\b/gi,
      /\bneed\s+you\s+to\s+write\s+(?:the\s+)?(?:text|copy|content)\b/gi,
    ];
    const partialPatterns = [
      /\b(?:will\s+send\s+(?:a\s+few|some)\s+(?:photos?|images?|details?)|we\s+have\s+(?:a\s+)?logo|have\s+some\s+(?:photos?|text|content))\b/gi,
    ];

    const clearMatches = [];
    for (const pat of clearPatterns) clearMatches.push(...findAllMatches(text, pat));

    const partialMatches = [];
    for (const pat of partialPatterns) partialMatches.push(...findAllMatches(text, pat));

    // Check if clearMatch itself contains vague quantity like "a few photos" without copy
    const filteredClear = clearMatches.filter((m) => {
      const hasCopy = /\b(?:text|copy|content)\b/i.test(m.phrase);
      const hasVisual = /\b(?:photo|image|logo|portrait|asset)/i.test(m.phrase);
      const hasVagueQty = /\b(?:a\s+few|some|several)\b/i.test(m.phrase);
      if (hasVagueQty || (!hasCopy && hasVisual)) {
        partialMatches.push(m);
        return false;
      }
      return true;
    });

    if (filteredClear.length > 0) {
      const quotes = dedupeQuotes(filteredClear.map((m) => ({ ...m, kind: 'confirmed' })));
      return {
        status: 'Confirmed',
        summary: quotes.map((q) => q.phrase).join('; '),
        quotes,
        reason: `Content responsibility stated: “${quotes[0].phrase}”.`,
        question: null,
        confirmedItems: [`Content supply: ${quotes[0].phrase}`],
      };
    }

    if (partialMatches.length > 0) {
      const quotes = dedupeQuotes(partialMatches.map((m) => ({ ...m, kind: 'unclear' })));
      return {
        status: 'Unclear',
        summary: `${quotes[0].phrase} (written copy & full assets To be confirmed)`,
        quotes,
        reason: `Partial asset statement (“${quotes[0].phrase}”), without clarifying who writes the page copy or supplies remaining assets/logo.`,
        question: 'Besides what you mentioned, who will write the page text and supply the logo and remaining images?',
        confirmedItems: [],
      };
    }

    return {
      status: 'Missing',
      summary: 'To be confirmed',
      quotes: [],
      reason: 'The request does not say who will write the copy or supply photos and logo files.',
      question: 'Will you supply the written text, logo, and photos, or do you need help creating them?',
      confirmedItems: [],
    };
  }

  function extractHosting(text) {
    const clearPatterns = [
      /\b(?:domain\s+and\s+hosting\s+(?:are|is)\s+(?:already\s+)?(?:active|ready|on|with)\s+[^.!\n]+|(?:hosted|hosting)\s+on\s+[a-z0-9.\-]+|deploy\s+to\s+(?:our|my)\s+[a-z0-9.\s\-]+)\b/gi,
      /\b(?:GoDaddy|Namecheap|Cloudflare|Hostinger|Vercel|Netlify|GitHub\s+Pages|AWS|DigitalOcean|Bluehost|SiteGround)\b/gi,
    ];
    const partialPatterns = [
      /\b(?:already\s+(?:have|own)\s+(?:a\s+)?domain|need\s+(?:a\s+)?domain|need\s+hosting|domain\s+only)\b/gi,
    ];

    const clearMatches = [];
    for (const pat of clearPatterns) clearMatches.push(...findAllMatches(text, pat));

    const partialMatches = [];
    for (const pat of partialPatterns) partialMatches.push(...findAllMatches(text, pat));

    if (clearMatches.length > 0) {
      const quotes = dedupeQuotes(clearMatches.map((m) => ({ ...m, kind: 'confirmed' })));
      return {
        status: 'Confirmed',
        summary: quotes.map((q) => q.phrase).join(', '),
        quotes,
        reason: `Domain/hosting details stated: ${quotes.map((q) => `“${q.phrase}”`).join(', ')}.`,
        question: null,
        confirmedItems: [`Hosting/Domain: ${quotes.map((q) => q.phrase).join(', ')}`],
      };
    }

    if (partialMatches.length > 0) {
      const quotes = dedupeQuotes(partialMatches.map((m) => ({ ...m, kind: 'unclear' })));
      return {
        status: 'Unclear',
        summary: `${quotes[0].phrase} (hosting/DNS access To be confirmed)`,
        quotes,
        reason: `Partial infrastructure detail (“${quotes[0].phrase}”), without clarifying both domain and hosting access.`,
        question: 'Do you also have hosting set up, and can you share registrar/DNS access when ready to launch?',
        confirmedItems: [],
      };
    }

    return {
      status: 'Missing',
      summary: 'To be confirmed',
      quotes: [],
      reason: 'Domain ownership, hosting setup, and launch access were not mentioned.',
      question: 'Do you already own a domain and hosting account, or should we include setup guidance?',
      confirmedItems: [],
    };
  }

  function extractApproval(text) {
    const clearPatterns = [
      /\b(?:\d+\s+rounds?\s+of\s+revisions?|two\s+rounds?\s+of\s+revisions?|one\s+round\s+of\s+revisions?)\b/gi,
      /\b(?:[A-Z][a-z]+\.?\s+[A-Z][a-z]+|[A-Za-z]+\s+team)\s+(?:giving|gives|will\s+give)\s+(?:final\s+)?(?:sign[-\s]?off|approval)\b/g,
      /\b(?:final\s+sign[-\s]?off|acceptance\s+criteria|milestone\s+approval|definition\s+of\s+done)\b/gi,
    ];
    const partialPatterns = [
      /\b(?:a\s+few\s+revisions?|some\s+revisions?|unlimited\s+revisions?|revisions?\s+included)\b/gi,
    ];

    const clearMatches = [];
    for (const pat of clearPatterns) clearMatches.push(...findAllMatches(text, pat));

    const partialMatches = [];
    for (const pat of partialPatterns) partialMatches.push(...findAllMatches(text, pat));

    if (clearMatches.length > 0) {
      const quotes = dedupeQuotes(clearMatches.map((m) => ({ ...m, kind: 'confirmed' })));
      return {
        status: 'Confirmed',
        summary: quotes.map((q) => q.phrase).join('; '),
        quotes,
        reason: `Approval/revision terms stated: ${quotes.map((q) => `“${q.phrase}”`).join(', ')}.`,
        question: null,
        confirmedItems: [`Approval/Revisions: ${quotes.map((q) => q.phrase).join('; ')}`],
      };
    }

    if (partialMatches.length > 0) {
      const quotes = dedupeQuotes(partialMatches.map((m) => ({ ...m, kind: 'unclear' })));
      return {
        status: 'Unclear',
        summary: `${quotes[0].phrase} (exact revision limit & approver To be confirmed)`,
        quotes,
        reason: `Mentions “${quotes[0].phrase}”, without specifying an exact revision cap or who signs off.`,
        question: 'How many rounds of revisions should we include, and who gives final sign-off?',
        confirmedItems: [],
      };
    }

    return {
      status: 'Missing',
      summary: 'To be confirmed',
      quotes: [],
      reason: 'No revision count, final sign-off owner, or launch criteria were mentioned.',
      question: 'Who will give final approval, and how many rounds of revisions should we plan for?',
      confirmedItems: [],
    };
  }

  const DECISION_EXTRACTORS = {
    deliverable: extractDeliverable,
    pages: extractPages,
    features: extractFeatures,
    timeline: extractTimeline,
    budget: extractBudget,
    constraints: extractConstraints,
    content: extractContent,
    hosting: extractHosting,
    approval: extractApproval,
  };

  /**
   * Build non-overlapping, lossless highlight segments across [0, text.length].
   */
  function buildHighlightSegments(text, rawSpans) {
    if (!text) return [];
    const boundaries = new Set([0, text.length]);
    const validSpans = rawSpans.filter((s) => s.start >= 0 && s.end > s.start && s.end <= text.length);

    for (const span of validSpans) {
      boundaries.add(span.start);
      boundaries.add(span.end);
    }

    const points = Array.from(boundaries).sort((a, b) => a - b);
    const segments = [];

    for (let i = 0; i < points.length - 1; i++) {
      const start = points[i];
      const end = points[i + 1];
      const sliceText = text.slice(start, end);
      const covering = validSpans.filter((s) => s.start <= start && s.end >= end);

      if (covering.length === 0) {
        segments.push({ text: sliceText, start, end, kind: 'plain', annotations: [] });
      } else {
        // Priority: vague > unclear > confirmed (so vague words inside a phrase are clearly flagged!)
        const hasVague = covering.some((c) => c.kind === 'vague');
        const hasUnclear = covering.some((c) => c.kind === 'unclear');
        const kind = hasVague ? 'vague' : hasUnclear ? 'unclear' : 'confirmed';
        segments.push({
          text: sliceText,
          start,
          end,
          kind,
          annotations: covering,
        });
      }
    }
    return segments;
  }

  /**
   * Main deterministic analysis entry point.
   * @param {string} rawText
   * @param {{ vagueTerms?: Array, requiredDecisions?: Array }} [customConfig]
   */
  function analyzeRequest(rawText, customConfig) {
    const defaults = getDefaultRules();
    const text = typeof rawText === 'string' ? rawText : '';
    const trimmed = text.trim();

    const vagueRules = (customConfig && customConfig.vagueTerms) || defaults.DEFAULT_VAGUE_TERMS;
    const decisionDefs = (customConfig && customConfig.requiredDecisions) || defaults.DEFAULT_REQUIRED_DECISIONS;

    if (!trimmed) {
      return {
        isEmpty: true,
        originalText: text,
        vagueFindings: [],
        decisions: [],
        counts: { confirmed: 0, unclear: 0, missing: 0, vagueTerms: 0 },
        highlightSegments: [],
        briefFields: [],
        deliverables: [],
        questions: { answerFirst: [], settleNext: [] },
      };
    }

    const vagueFindings = findVagueTerms(text, vagueRules);
    const decisions = [];
    const rawSpans = [];

    for (const vague of vagueFindings) {
      rawSpans.push({
        kind: 'vague',
        start: vague.start,
        end: vague.end,
        label: `Vague term (${vague.category})`,
        reason: vague.reason,
        phrase: vague.phrase,
      });
    }

    for (const def of decisionDefs) {
      if (!def || def.enabled === false) continue;
      const extractor = DECISION_EXTRACTORS[def.id];
      let result;

      if (extractor) {
        result = extractor(text, vagueFindings);
      } else {
        // Support team-added custom required decisions via keyword list
        const keywords = Array.isArray(def.keywords)
          ? def.keywords.filter((k) => k && k.trim())
          : String(def.keywords || '')
              .split(',')
              .map((k) => k.trim())
              .filter(Boolean);

        const matches = [];
        for (const kw of keywords) {
          const re = new RegExp(`\\b${escapeRegex(kw)}\\b`, 'gi');
          matches.push(...findAllMatches(text, re));
        }

        if (matches.length > 0) {
          const quotes = dedupeQuotes(matches.map((m) => ({ ...m, kind: 'confirmed' })));
          result = {
            status: 'Confirmed',
            summary: quotes.map((q) => q.phrase).join(', '),
            quotes,
            reason: `Matched custom decision keyword(s): ${quotes.map((q) => `“${q.phrase}”`).join(', ')}.`,
            question: null,
            confirmedItems: quotes.map((q) => `${def.title}: ${q.phrase}`),
          };
        } else {
          result = {
            status: 'Missing',
            summary: 'To be confirmed',
            quotes: [],
            reason: def.missingReason || `${def.title} was not mentioned in the request.`,
            question: def.missingQuestion || `Could you clarify your requirements for ${def.title}?`,
            confirmedItems: [],
          };
        }
      }

      const decisionEntry = {
        id: def.id,
        title: def.title,
        briefLabel: def.briefLabel || def.title,
        priority: def.priority === 'next' ? 'next' : 'first',
        status: result.status,
        summary: result.summary,
        quotes: result.quotes,
        reason: result.reason,
        question: result.question,
        confirmedItems: result.confirmedItems || [],
      };

      decisions.push(decisionEntry);

      for (const q of result.quotes) {
        rawSpans.push({
          kind: q.kind === 'unclear' ? 'unclear' : 'confirmed',
          start: q.start,
          end: q.end,
          label: `${def.title} (${result.status})`,
          reason: result.reason,
          phrase: q.phrase,
        });
      }
    }

    const highlightSegments = buildHighlightSegments(text, rawSpans);

    const counts = {
      confirmed: decisions.filter((d) => d.status === 'Confirmed').length,
      unclear: decisions.filter((d) => d.status === 'Unclear').length,
      missing: decisions.filter((d) => d.status === 'Missing').length,
      vagueTerms: vagueFindings.length,
    };

    // Build editable brief fields from confirmed details ONLY; unresolved = "To be confirmed"
    const briefFields = decisions.map((d) => ({
      id: d.id,
      label: d.briefLabel,
      status: d.status,
      value: d.status === 'Confirmed' ? d.summary : d.summary.includes('To be confirmed') ? d.summary : 'To be confirmed',
      sourceQuotes: d.quotes.map((q) => q.phrase),
    }));

    // Build deliverables checklist from confirmed details only
    const deliverables = [];
    for (const d of decisions) {
      if (d.confirmedItems && d.confirmedItems.length > 0) {
        for (const itemText of d.confirmedItems) {
          deliverables.push({
            id: `${d.id}-${deliverables.length + 1}`,
            text: itemText,
            source: d.quotes.map((q) => `“${q.phrase}”`).join(', '),
            checked: true,
          });
        }
      }
    }

    // Build prioritised, deduplicated client questions split into "Answer first" and "Settle next"
    const answerFirst = [];
    const settleNext = [];
    const seenQuestions = new Set();

    const addQuestion = (priority, textVal, tag) => {
      if (!textVal) return;
      const normalized = textVal.trim().toLowerCase();
      if (seenQuestions.has(normalized)) return;
      seenQuestions.add(normalized);
      const item = { id: `q-${seenQuestions.size}`, text: textVal.trim(), tag };
      if (priority === 'first') answerFirst.push(item);
      else settleNext.push(item);
    };

    for (const d of decisions) {
      if (d.status !== 'Confirmed' && d.question) {
        addQuestion(d.priority, d.question, `${d.title} · ${d.status}`);
      }
    }

    for (const v of vagueFindings) {
      addQuestion(v.priority, v.question, `Vague term: “${v.phrase}”`);
    }

    return {
      isEmpty: false,
      originalText: text,
      vagueFindings,
      decisions,
      counts,
      highlightSegments,
      briefFields,
      deliverables,
      questions: {
        answerFirst,
        settleNext,
      },
    };
  }

  const api = {
    analyzeRequest: analyzeRequest,
    findVagueTerms: findVagueTerms,
    buildHighlightSegments: buildHighlightSegments,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.BriefReadyAnalyzer = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
