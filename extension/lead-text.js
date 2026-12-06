// Client-side limits mirror the n8n lead intake workflow. This is UX
// validation only; the workflow remains authoritative.
(function (root) {
  const DISPLAY_NAME_MAX = 120;
  const NOTES_MAX = 2000;
  const COHORT_MAX = 80;
  const INITIAL_DRAFT_MAX = 4000;

  function validateLeadText(displayName, notes, cohort = '', initialDraft = '') {
    const values = {
      displayName: String(displayName ?? '').trim(),
      notes: String(notes ?? '').trim(),
      cohort: String(cohort ?? '').trim(),
      initialDraft: String(initialDraft ?? '').trim(),
    };
    if (values.displayName.length > DISPLAY_NAME_MAX) {
      return { valid: false, message: `Display name must be ${DISPLAY_NAME_MAX} characters or fewer.` };
    }
    if (values.notes.length > NOTES_MAX) {
      return { valid: false, message: `Notes must be ${NOTES_MAX} characters or fewer.` };
    }
    if (values.cohort.length > COHORT_MAX) {
      return { valid: false, message: `Cohort must be ${COHORT_MAX} characters or fewer.` };
    }
    if (values.initialDraft.length > INITIAL_DRAFT_MAX) {
      return { valid: false, message: `Initial draft must be ${INITIAL_DRAFT_MAX} characters or fewer.` };
    }
    return { valid: true, message: '', ...values };
  }

  const api = { DISPLAY_NAME_MAX, NOTES_MAX, COHORT_MAX, INITIAL_DRAFT_MAX, validateLeadText };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.OutreachLeadText = api;
})(globalThis);
