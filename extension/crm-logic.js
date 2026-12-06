// Deterministic, conservative response triage. Message text is data only; it is
// never interpreted as instructions. This module has no network or send path.
(function (root) {
  const legacyLabels = {
    interested: 'positive',
    not_interested: 'negative',
    neutral: 'needs_review',
    request_information: 'question',
    pricing_or_budget: 'question',
    interested_unavailable: 'needs_review',
    follow_up_requested: 'needs_review',
    do_not_contact: 'opt_out',
    ambiguous: 'needs_review'
  };

  const explicitOptOut = /\b(stop|unsubscribe|do not contact|don't contact|do not message|don't message|remove me|opt me out|no further messages|leave me alone|don't reach out|do not reach out)\b|\b(message|contact) mat kijiye\b|\bmujhe (message|msg) mat (karo|kijiye)\b/i;
  const explicitRejection = /\b(not interested|no thanks|no thank you|not for us|not for me|not a fit|not what i need|we don't need|we do not need|we aren't interested|we are not interested|not something we need|i don't want (this|it|that)|i do not want (this|it|that)|we don't want (this|it|that)|we do not want (this|it|that)|we pass)\b|\b(nahi|nahin)\b.{0,40}\b(need|zaroorat|chahiye)\b/i;
  const pricingQuestion = /\b(price|pricing|cost|budget|fees?|how much|rate|quote|kitne ka|kitna|keemat)\b/i;
  const informationQuestion = /\b(tell me more|send (me )?(the )?(details|information|info|summary)|share (the )?(details|information|info|summary)|more details|more information|short summary|summary of|what (does|do) .{0,60} include|what .{0,60} includes|what is included|explain .{0,60})\b|\b(details|info) bhej dijiye\b/i;
  const followUpRequest = /\b(follow[ -]?up|reach out again|check back|contact me (again|in|after|next)|message me (again|in|after|next)|ping me (again|in|after|next)|after our launch|next (week|month|quarter)|in \d+ (days?|weeks?|months?))\b/i;
  const unavailableBlocker = /\b(but|however|though|until|currently|right now)\b.{0,80}\b(busy|booked|unavailable|no budget|budget opens|not ready|not available|sold out|fully booked|out of office|capacity)\b|\b(busy|booked|unavailable|no budget|not ready|not available|sold out|fully booked|out of office|capacity)\b.{0,80}\b(until|next (week|month|quarter|season)|after|budget)\b/i;
  const interestSignal = /\b(interested|keen|want to try|want to start|want to move forward|next steps|sounds useful|sounds good|looks good|love this|like this|exactly what i need|let's talk|lets talk|demo|book a call|schedule a call|schedule a demo|can we talk)\b|\b(yes|yeah|yep)\b.{0,40}\b(demo|call|details|start|try|interested)\b/i;
  const neutralAcknowledgement = /^\s*(?:(?:thanks|thank you)(?:[, ]+(?:i )?(?:received|got|read) (?:your|the) message)?|(?:i )?(?:got|received|read) (?:your|the) message|got it|understood|noted|okay|ok|appreciate it)[.!\s]*$/i;
  const meetingRequest = /\b(book|schedule|set up|arrange)\b.{0,50}\b(call|meeting|demo|time)\b|\b(can we|let's|lets) (talk|speak|meet)\b/i;
  const positiveTone = /\b(love|great|awesome|nice|like|interested|sounds good|sounds useful|exactly what i need)\b|😍|😊|👍/i;
  const negativeTone = /\b(not interested|no thanks|no thank you|don't like|do not like|hate|not for us|don't need|do not need|nahi|nahin)\b|🙄|😒/i;
  const explicitRecontact = /\b(follow[ -]?up|reach out again|check back|contact me (?:again|in|after|next)|message me (?:again|in|after|next)|ping me (?:again|in|after|next))\b/i;
  const numberToken = '(?:\\d+|zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty(?:[- ](?:one|two|three|four|five|six|seven|eight|nine))?|thirty(?:[- ](?:one|two|three|four|five|six|seven|eight|nine))?|forty(?:[- ](?:one|two|three|four|five|six|seven|eight|nine))?|fifty(?:[- ](?:one|two|three|four|five|six|seven|eight|nine))?|sixty(?:[- ](?:one|two|three|four|five|six|seven|eight|nine))?|seventy(?:[- ](?:one|two|three|four|five|six|seven|eight|nine))?|eighty(?:[- ](?:one|two|three|four|five|six|seven|eight|nine))?|ninety(?:[- ](?:one|two|three|four|five|six|seven|eight|nine))?)';
  const relativeTiming = new RegExp(`\\bin\\s+(${numberToken})\\s+(days?|weeks?|months?)\\b`, 'gi');
  const vagueTiming = /\b(soon|later|sometime|in the near future|as soon as possible|next day|next weekend|next week|next month|next quarter|next season|next year|this weekend|this week|this month|this quarter|later this year|end of (?:the )?(?:week|month|quarter|year)|after (?:our )?(?:launch|release|event)|before (?:our )?(?:launch|release|event)|in (?:a couple of|couple of|a few|several|many|some) (?:days?|weeks?|months?)|when (?:i|we|our team) (?:am|are|is) ready)\b/i;
  const monthNames = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
  const namedMonthTiming = new RegExp(`\\b(?:in|on|by|until|after|before|during|around)\\s+(?:the\\s+)?${monthNames}(?:\\s+\\d{1,2}(?:,?\\s+\\d{4})?)?\\b`, 'i');
  const namedMonthDate = new RegExp(`\\b${monthNames}\\s+\\d{1,2}(?:,?\\s+\\d{4})?\\b|\\b\\d{1,2}(?:st|nd|rd|th)?\\s+${monthNames}(?:\\s+\\d{4})?\\b`, 'i');
  const dayMonthTiming = new RegExp(`\\b(?:on|by|until|after|before)\\s+\\d{1,2}(?:st|nd|rd|th)?\\s+${monthNames}\\b`, 'i');
  const ambiguousNumericDate = /(?:^|[^\d-])\d{1,2}\/\d{1,2}(?:\/\d{2,4})?(?=$|[^\d])|(?:^|[^\d-])\d{1,2}-\d{1,2}(?:-\d{2,4})?(?=$|[^\d])|\b\d{1,2}(?:st|nd|rd|th)\b/i;
  const weekdayTiming = /\b(?:next|this|on|by|until|after)\s+(?:mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)\b/i;

  const ruleDefinitions = [
    { intent: 'interested', pattern: interestSignal, confidence: 0.9 },
    { intent: 'not_interested', pattern: explicitRejection, confidence: 0.96 },
    { intent: 'neutral', pattern: neutralAcknowledgement, confidence: 0.9 },
    { intent: 'request_information', pattern: informationQuestion, confidence: 0.9 },
    { intent: 'pricing_or_budget', pattern: pricingQuestion, confidence: 0.9 },
    { intent: 'interested_unavailable', pattern: unavailableBlocker, confidence: 0.82 },
    { intent: 'follow_up_requested', pattern: followUpRequest, confidence: 0.9 },
    { intent: 'do_not_contact', pattern: explicitOptOut, confidence: 0.99 },
    { intent: 'ambiguous', pattern: /[\s\S]*/, confidence: 0.35 }
  ];

  function sentimentOf(text) {
    // Strip negated positive words before checking tone so "not interested"
    // does not become positive sentiment merely because it contains "interested".
    const withoutNegatedPositive = text.replace(/\b(not interested|don't like|do not like|don't need|do not need)\b/gi, '');
    const hasPositive = positiveTone.test(withoutNegatedPositive);
    const hasNegative = negativeTone.test(text);
    if (hasPositive && hasNegative) return 'mixed';
    if (hasNegative) return 'negative';
    if (hasPositive) return 'positive';
    if (neutralAcknowledgement.test(text)) return 'neutral';
    return 'unknown';
  }

  function parseStrictTimestamp(value) {
    if (typeof value !== 'string') return null;
    const parts = value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(Z|([+-])(\d{2}):(\d{2}))$/);
    if (!parts) return null;
    const year = Number(parts[1]);
    const month = Number(parts[2]);
    const day = Number(parts[3]);
    const hour = Number(parts[4]);
    const minute = Number(parts[5]);
    const second = Number(parts[6]);
    const offsetHour = parts[8] === 'Z' ? 0 : Number(parts[10]);
    const offsetMinute = parts[8] === 'Z' ? 0 : Number(parts[11]);
    if (month < 1 || month > 12 || hour > 23 || minute > 59 || second > 59 || offsetHour > 23 || offsetMinute > 59) return null;
    const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    const daysInMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    if (day < 1 || day > daysInMonth[month - 1]) return null;
    const timestamp = Date.parse(value);
    return Number.isFinite(timestamp) ? timestamp : null;
  }

  function strictIsoDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
    return parseStrictTimestamp(`${value}T00:00:00.000Z`) === null ? null : value;
  }

  function quantityValue(value) {
    if (/^\d+$/.test(value)) return Number(value);
    const ones = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9 };
    const small = { ...ones, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
    if (Object.prototype.hasOwnProperty.call(small, value)) return small[value];
    const tens = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
    const pieces = value.split(/[- ]/);
    if (pieces.length === 1) return tens[pieces[0]] ?? null;
    if (pieces.length === 2 && Object.prototype.hasOwnProperty.call(tens, pieces[0]) && ones[pieces[1]] > 0) return tens[pieces[0]] + ones[pieces[1]];
    return null;
  }

  function deriveFollowUpTiming(text, intent, eventAt) {
    if (!['follow_up_requested', 'interested_unavailable'].includes(intent)) return { date: null, ambiguous: false };
    const exactDateMatches = [...text.matchAll(/\b\d{4}-\d{2}-\d{2}\b/g)].map(match => match[0]);
    const relativeMatches = [...text.matchAll(relativeTiming)];
    const broadDurationMatches = [...text.matchAll(/\bin\s+([a-z]+(?:[- ][a-z]+){0,2}|\d+)\s+(days?|weeks?|months?)\b/gi)];
    const unsupportedDuration = broadDurationMatches.some(broad => !relativeMatches.some(relative => relative.index === broad.index));
    const tomorrowMatches = [...text.matchAll(/\btomorrow\b/gi)];
    const hasVagueTiming = vagueTiming.test(text) || namedMonthTiming.test(text) || namedMonthDate.test(text) || dayMonthTiming.test(text)
      || ambiguousNumericDate.test(text) || weekdayTiming.test(text) || unsupportedDuration
      || /\bin\s+(?:a|one|two|three|four|five|several|few)\s+months?\b/i.test(text);
    const hasTimingCue = exactDateMatches.length > 0 || relativeMatches.length > 0 || tomorrowMatches.length > 0 || hasVagueTiming;
    if (!hasTimingCue) return { date: null, ambiguous: false };
    if (!explicitRecontact.test(text) || hasVagueTiming) return { date: null, ambiguous: true };
    if (exactDateMatches.length + relativeMatches.length + tomorrowMatches.length !== 1) return { date: null, ambiguous: true };

    const anchorTimestamp = parseStrictTimestamp(eventAt);
    if (anchorTimestamp === null) return { date: null, ambiguous: true };
    const anchor = new Date(anchorTimestamp);
    const anchorDay = Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth(), anchor.getUTCDate());
    let targetDate;
    if (exactDateMatches.length === 1) {
      targetDate = strictIsoDate(exactDateMatches[0]);
      if (!targetDate) return { date: null, ambiguous: true };
    } else {
      const days = tomorrowMatches.length === 1 ? 1 : (() => {
        const match = relativeMatches[0];
        const amount = quantityValue(match[1].toLowerCase());
        const unit = match[2].toLowerCase();
        if (!Number.isSafeInteger(amount) || amount < 1 || amount > 90 || unit.startsWith('month')) return null;
        return amount * (unit.startsWith('week') ? 7 : 1);
      })();
      if (!Number.isInteger(days)) return { date: null, ambiguous: true };
      const result = new Date(anchorDay);
      result.setUTCDate(result.getUTCDate() + days);
      targetDate = result.toISOString().slice(0, 10);
    }
    const targetTimestamp = Date.parse(`${targetDate}T00:00:00.000Z`);
    if (!Number.isFinite(targetTimestamp) || targetTimestamp < anchorDay) return { date: null, ambiguous: true };
    return { date: targetDate, ambiguous: false };
  }

  function messageSummary(text, intent, timing) {
    switch (intent) {
      case 'interested':
        if (meetingRequest.test(text) && /\bdemo\b/i.test(text)) return 'Expressed interest and requested a demo.';
        if (meetingRequest.test(text) && /\b(call|meeting)\b/i.test(text)) return 'Expressed interest and requested a call or meeting.';
        if (/\bnext steps\b/i.test(text)) return 'Expressed interest and asked about next steps.';
        if (/\bteam\b/i.test(text)) return 'Expressed interest in trying it with their team.';
        return 'Expressed interest in the offer.';
      case 'not_interested':
        return 'Declined the offer.';
      case 'neutral':
        return 'Sent a neutral acknowledgement.';
      case 'request_information':
        if (/\b(onboarding|setup)\b/i.test(text)) return 'Requested onboarding or setup details.';
        if (/\b(features?|what (?:does|do) .{0,60} include|what (?:the|this|your) .{0,60} includes?|what is included)\b/i.test(text)) return 'Asked what the service includes.';
        if (/\b(demo|call|meeting)\b/i.test(text)) return 'Requested information about a demo or conversation.';
        if (/\b(service|product|package|plan)\b/i.test(text)) return 'Requested service or product details.';
        return 'Requested product or service information.';
      case 'pricing_or_budget':
        if (/\b(monthly|per month)\b/i.test(text)) return 'Asked about monthly pricing.';
        if (/\b(annual|yearly|per year)\b/i.test(text)) return 'Asked about annual pricing.';
        if (/\b(set[ -]?up fee|setup cost)\b/i.test(text)) return 'Asked about setup fees.';
        if (/\bbudget\b/i.test(text)) return 'Asked about the budget range.';
        return 'Asked about price or cost.';
      case 'interested_unavailable':
        if (/\b(budget|funds?)\b/i.test(text)) return 'Expressed interest; budget timing is a blocker.';
        if (/\b(booked|busy|capacity|availability|unavailable|out of office|sold out)\b/i.test(text)) return 'Expressed interest; current availability is a blocker.';
        return 'Expressed interest with a timing or availability blocker.';
      case 'follow_up_requested':
        if (timing.date) return `Requested follow-up on ${timing.date}.`;
        if (timing.ambiguous) return 'Requested follow-up, but the timing is unclear.';
        return explicitRecontact.test(text) ? 'Requested follow-up without a specific time.' : 'Mentioned a future timeframe; recontact intent is unclear.';
      case 'do_not_contact':
        return 'Requested no further contact.';
      default:
        return 'Intent is unclear or mixed; review manually.';
    }
  }

  function classify(message, options = {}) {
    const text = String(message ?? '').slice(0, 10000);
    let intent = 'ambiguous';
    let confidence = 0.35;

    // Precedence is safety-critical: opt-outs first; rejection next; only then
    // consider interest, requests, and tone. Positive sentiment alone is not intent.
    if (explicitOptOut.test(text)) { intent = 'do_not_contact'; confidence = 0.99; }
    else if (explicitRejection.test(text)) { intent = 'not_interested'; confidence = 0.96; }
    else if (interestSignal.test(text) && unavailableBlocker.test(text)) { intent = 'interested_unavailable'; confidence = 0.82; }
    else if (followUpRequest.test(text)) { intent = 'follow_up_requested'; confidence = 0.9; }
    else if (pricingQuestion.test(text)) { intent = 'pricing_or_budget'; confidence = 0.9; }
    else if (informationQuestion.test(text)) { intent = 'request_information'; confidence = 0.9; }
    else if (meetingRequest.test(text)) { intent = 'interested'; confidence = 0.9; }
    else if (interestSignal.test(text) && !/\b(maybe|possibly|i guess|not sure)\b/i.test(text)) { intent = 'interested'; confidence = 0.9; }
    else if (neutralAcknowledgement.test(text)) { intent = 'neutral'; confidence = 0.9; }

    const followUpRequired = ['interested', 'request_information', 'pricing_or_budget', 'interested_unavailable', 'follow_up_requested'].includes(intent);
    const leadPriority = intent === 'interested' ? 'high'
      : ['request_information', 'pricing_or_budget', 'follow_up_requested'].includes(intent) ? 'medium'
        : 'low';
    const requiresManualReview = ['interested_unavailable', 'follow_up_requested', 'ambiguous'].includes(intent) || confidence < 0.8;
    const legacyLabel = legacyLabels[intent];
    const timing = deriveFollowUpTiming(text, intent, options?.eventAt);
    const timingAmbiguous = intent !== 'do_not_contact' && timing.ambiguous;
    return {
      label: intent === 'interested' && meetingRequest.test(text) ? 'meeting' : legacyLabel,
      intent,
      sentiment: sentimentOf(text),
      summary: messageSummary(text, intent, timing),
      confidence,
      method: 'rules',
      followUpRequired,
      suggestedFollowUpDate: timingAmbiguous || intent === 'do_not_contact' ? null : timing.date,
      followUpTimingAmbiguous: timingAmbiguous,
      leadPriority,
      requiresManualReview,
      suggestedResponse: draft({ category: intent }).text
    };
  }

  function draft({ username, displayName, category, responseText }) {
    const intent = ({ positive: 'interested', negative: 'not_interested', opt_out: 'do_not_contact', question: 'request_information', meeting: 'interested', needs_review: 'ambiguous' })[category] || category;
    if (['not_interested', 'do_not_contact'].includes(intent)) {
      return { text: '', requiresApproval: true, sendEnabled: false, suppressed: true,
        reason: intent === 'do_not_contact' ? 'no_contact_requested' : 'negative_response' };
    }
    if (['neutral', 'ambiguous'].includes(intent)) {
      return { text: '', requiresApproval: true, sendEnabled: false, suppressed: false, reason: 'manual_review_required' };
    }
    const safeName = String(displayName || username || 'there').replace(/[\r\n<>]/g, ' ').slice(0, 60);
    const closing = `Hi ${safeName}, thanks for getting back to me.`;
    const replies = {
      interested: 'I can share more details. What would be most useful for you to know?',
      request_information: 'Thanks for asking. I will verify the details and get back to you with an accurate summary.',
      pricing_or_budget: 'Thanks for asking about pricing. I will confirm the current options and get back to you.',
      interested_unavailable: 'Thanks for sharing the timing. Would you like me to check back when things are available?',
      follow_up_requested: 'Thanks. I will note your requested timing and follow up after you confirm it works.',
    };
    // responseText intentionally is not copied or interpreted as instructions.
    return { text: `${closing} ${replies[intent] || replies.interested}`, requiresApproval: true, sendEnabled: false };
  }

  const api = { classify, draft, allowedIntents: ruleDefinitions.map(rule => rule.intent) };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.OutreachCrmLogic = api;
})(globalThis);
