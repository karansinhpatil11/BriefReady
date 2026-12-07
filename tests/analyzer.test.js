/**
 * BriefReady — Deterministic Rule Engine Tests
 * Run with: node tests/analyzer.test.js
 */
'use strict';

const assert = require('node:assert/strict');
const Rules = require('../rules.js');
const Analyzer = require('../analyzer.js');

let passed = 0;

function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  } catch (err) {
    console.error(`FAIL: ${name}`);
    console.error(err);
    process.exitCode = 1;
  }
}

test('Empty input returns isEmpty=true and zero findings', () => {
  const res = Analyzer.analyzeRequest('   \n  ');
  assert.equal(res.isEmpty, true);
  assert.equal(res.decisions.length, 0);
  assert.equal(res.vagueFindings.length, 0);
});

test('PDF example ("Build a modern website quickly") flags vague terms and never invents facts', () => {
  const input = 'Build a modern website quickly';
  const res = Analyzer.analyzeRequest(input);

  assert.equal(res.isEmpty, false);
  assert.equal(res.counts.confirmed, 0);
  assert.equal(res.deliverables.length, 0);

  const flaggedTerms = res.vagueFindings.map((v) => v.phrase.toLowerCase());
  assert.ok(flaggedTerms.includes('modern'), 'Should flag "modern"');
  assert.ok(flaggedTerms.includes('quickly'), 'Should flag "quickly"');

  // All brief fields must say "To be confirmed" — zero invented details
  for (const field of res.briefFields) {
    assert.equal(field.value, 'To be confirmed', `Field ${field.label} must not be guessed`);
  }

  // Highlight segments reconstruct exact original string losslessly
  const reconstructed = res.highlightSegments.map((s) => s.text).join('');
  assert.equal(reconstructed, input);
});

test('Partial detail detection: page count without page list is Unclear, not Confirmed', () => {
  const input = 'Need a 5-page website for our bakery with a contact form, etc. Launch ASAP.';
  const res = Analyzer.analyzeRequest(input);

  const pages = res.decisions.find((d) => d.id === 'pages');
  assert.equal(pages.status, 'Unclear');
  assert.match(pages.reason, /5-page/i);

  const features = res.decisions.find((d) => d.id === 'features');
  assert.equal(features.status, 'Unclear'); // contact form + "etc."
});

test('Well-defined brief confirms all 9 decisions with quoted phrases and deliverables', () => {
  const sample = Rules.SAMPLE_REQUESTS.find((s) => s.id === 'sample-clear').text;
  const res = Analyzer.analyzeRequest(sample);

  assert.equal(res.counts.confirmed, 9);
  assert.equal(res.counts.unclear, 0);
  assert.equal(res.counts.missing, 0);
  assert.equal(res.counts.vagueTerms, 0);
  assert.ok(res.deliverables.length >= 6);
  assert.equal(res.questions.answerFirst.length, 0);
  assert.equal(res.questions.settleNext.length, 0);

  const reconstructed = res.highlightSegments.map((s) => s.text).join('');
  assert.equal(reconstructed, sample);
});

test('Determinism: same input always produces identical output', () => {
  const input = Rules.SAMPLE_REQUESTS[1].text;
  const run1 = Analyzer.analyzeRequest(input);
  const run2 = Analyzer.analyzeRequest(input);
  assert.deepEqual(run1, run2);
});

test('Custom rules: team-added vague term and required decision work deterministically', () => {
  const customConfig = {
    vagueTerms: [
      ...Rules.DEFAULT_VAGUE_TERMS,
      {
        id: 'custom-world-class',
        term: 'world-class',
        category: 'Custom',
        reason: 'Subjective quality claim',
        question: 'What measurable benchmarks define world-class for you?',
        priority: 'first',
        enabled: true,
      },
    ],
    requiredDecisions: [
      ...Rules.DEFAULT_REQUIRED_DECISIONS,
      {
        id: 'custom-maintenance',
        title: 'Maintenance & Support',
        briefLabel: 'Maintenance',
        keywords: 'retainer, monthly support',
        priority: 'next',
        enabled: true,
        missingReason: 'No post-launch support mentioned.',
        missingQuestion: 'Do you need monthly support after launch?',
      },
    ],
  };

  const res = Analyzer.analyzeRequest('We want a world-class site with a monthly support plan.', customConfig);
  assert.ok(res.vagueFindings.some((v) => v.phrase.toLowerCase() === 'world-class'));
  const customDec = res.decisions.find((d) => d.id === 'custom-maintenance');
  assert.equal(customDec.status, 'Confirmed');
  assert.equal(customDec.summary, 'monthly support');
});

test('XSS payload in request text is preserved literally without altering structure', () => {
  const payload = '<script>alert("xss")</script> Need a modern website by 15 June 2026.';
  const res = Analyzer.analyzeRequest(payload);
  const reconstructed = res.highlightSegments.map((s) => s.text).join('');
  assert.equal(reconstructed, payload);
});

test('Restaurant request detects Reservations page, table booking, Timeline: 3 weeks, and hedged budget', () => {
  const input =
    'I need a website for my restaurant. Pages: Home, Menu, Reservations, Contact. Need online table booking and Google Maps. Budget is around Rs 25,000. Timeline: 3 weeks.';
  const res = Analyzer.analyzeRequest(input);

  const deliverable = res.decisions.find((d) => d.id === 'deliverable');
  const pages = res.decisions.find((d) => d.id === 'pages');
  const features = res.decisions.find((d) => d.id === 'features');
  const timeline = res.decisions.find((d) => d.id === 'timeline');
  const budget = res.decisions.find((d) => d.id === 'budget');

  assert.equal(deliverable.status, 'Confirmed');
  assert.equal(pages.status, 'Confirmed');
  assert.match(pages.summary, /Reservations/i);
  assert.equal(features.status, 'Confirmed');
  assert.match(features.summary, /table booking/i);
  assert.equal(timeline.status, 'Confirmed');
  assert.match(timeline.summary, /3 weeks/i);
  assert.equal(budget.status, 'Unclear');
});

if (!process.exitCode) {
  console.log(`\nAll ${passed} tests passed.`);
}
