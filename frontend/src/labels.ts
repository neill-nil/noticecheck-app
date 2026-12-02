// Plain-English names for the engine's codes. One place, so the report, form and demo pages agree.

export const DEFECTS: Record<string, { title: string; plain: string }> = {
  hearing_75_4: { title: 'Personal hearing', plain: 'A real chance to be heard before the order (s.75(4)).' },
  adjournment_75_5: { title: 'Adjournments', plain: 'Requests to put off the hearing handled properly (s.75(5)).' },
  reply_not_considered: { title: 'Reply considered', plain: 'The order deals with the reply that was filed (s.75(6)).' },
  non_speaking_order: { title: 'Reasons in the order', plain: 'The order gives real reasons for its decision (s.75(6)).' },
  demand_beyond_scn: { title: 'Demand within the notice', plain: 'The order demands no more than the notice proposed (s.75(7)).' },
  service_169: { title: 'Service', plain: 'The notice and order were properly delivered (s.169).' },
  signature: { title: 'Signature', plain: 'The notice and order are signed (rule 26(3)).' },
  summary_only: { title: 'Detailed notice', plain: 'A full notice was issued, not just the DRC-01 summary (rule 142(1)).' },
  limitation: { title: 'Time limit', plain: 'The notice and order were issued within the time the law allows.' },
  extension_notification_validity: { title: 'Extended time limits', plain: 'Whether the s.168A extensions of the time limit are valid.' },
  consolidated_scn: { title: 'One notice, several years', plain: 'Whether one notice may cover several financial years.' },
  section_74_ingredients: { title: 'Grounds for section 74', plain: 'A s.74 notice must allege fraud, wilful misstatement or suppression.' },
  other_procedural: { title: 'Other procedure', plain: 'Any other procedural lapse.' },
}

// Checks that can only be judged once an order exists.
export const ORDER_STAGE = new Set(['adjournment_75_5', 'reply_not_considered', 'non_speaking_order', 'demand_beyond_scn'])

export type Verdict = 'defect' | 'contested' | 'cant_tell' | 'no_defect'

export const VERDICTS: Record<Verdict, { label: string; text: string; bg: string; border: string }> = {
  defect: { label: 'Defect', text: 'text-defect', bg: 'bg-defect-soft', border: 'border-l-defect' },
  contested: { label: 'Contested', text: 'text-contested', bg: 'bg-contested-soft', border: 'border-l-contested' },
  cant_tell: { label: "Can't tell", text: 'text-unclear', bg: 'bg-unclear-soft', border: 'border-l-unclear' },
  no_defect: { label: 'No defect', text: 'text-ok', bg: 'bg-ok-soft', border: 'border-l-ok' },
}

export const HANDOFF: Record<string, string> = {
  deadline_tight: 'The reply is due within 7 days.',
  recovery_threat: 'Recovery or attachment has started.',
  out_of_scope: 'Outside what this tool covers (only sections 73/74, up to FY 2023-24).',
  unclear: 'Too much is unknown to judge most checks.',
  defect_free: 'No defect was found, so any challenge would rest on the merits; a professional should look at those.',
}

export const COURT_FINDING: Record<string, string> = {
  defect_found: 'Court found this defect',
  defect_rejected: 'Court rejected this complaint',
  not_decided: 'Argued, not decided',
}

export const EVENT_TYPES: Record<string, string> = {
  scrutiny_notice: 'Scrutiny notice (ASMT-10)',
  pre_scn_intimation: 'Pre-notice intimation (DRC-01A)',
  scn_issued: 'Show cause notice issued',
  reply_filed: 'Reply filed',
  reply_not_filed: 'No reply filed',
  extension_requested: 'More time to reply requested',
  extension_granted: 'More time to reply granted',
  hearing_requested: 'Hearing requested',
  hearing_scheduled: 'Hearing date fixed',
  hearing_adjourned: 'Hearing adjourned',
  adjournment_requested: 'Adjournment requested',
  hearing_attended: 'Hearing attended',
  hearing_missed: 'Hearing missed',
  order_passed: 'Order passed',
  rectification_rejected: 'Rectification rejected',
  appeal_dismissed: 'Appeal dismissed',
  recovery_or_attachment: 'Recovery or bank attachment',
  earlier_writ: 'Earlier writ petition',
  other: 'Other',
}

export const CONTENT_TYPES: Record<string, string> = {
  scn_ground: 'The notice alleges',
  fraud_allegation: 'The notice alleges fraud or suppression',
  reply_point: 'The reply argues',
  order_reasoning: 'The order says',
}

export const SERVICE_MODES: Record<string, string> = {
  portal_additional_notices_tab: "GST portal, 'Additional Notices' tab",
  portal_notices_tab: "GST portal, 'Notices and Orders' tab",
  portal_unspecified: 'GST portal (tab not known)',
  email: 'Email',
  registered_post: 'Registered post',
  hand_delivery: 'By hand',
  not_served: 'Never received',
}

const FIELDS: Record<string, string> = {
  provision: 'the section (73 or 74)', financial_years: 'the financial years',
  'notices.0.date': 'the date of the notice', 'notices.0.reply_due': 'the reply deadline',
  'notices.0.hearing_date_given': 'whether the notice gave a hearing date', 'notices.0.hearing_date': 'the hearing date',
  'notices.0.service_mode': 'how the notice reached you', 'notices.0.signed': 'whether the notice is signed',
  'notices.0.summary_only': 'whether a detailed notice was issued, or only the DRC-01 summary',
  'order.date': 'the date of the order', 'order.signed': 'whether the order is signed',
  'order.service_mode': 'how the order reached you', events: 'the steps in the proceeding',
  document_contents: 'what the notice, reply and order say',
}

/** Engine field paths ("notices.0.service_mode") in plain words; free text passes through. */
export function plainMissing(m: string): string {
  if (FIELDS[m]) return FIELDS[m]
  return /^[a-z_]+(\.[a-z0-9_]+)+$/.test(m) ? m.replace(/\.0\./g, ' ').replace(/[._]/g, ' ') : m
}

// What each live pipeline step means, for the progress view.
export function stepLabel(s: { stage: string; tool?: string | null; defect?: string; by?: string; args?: Record<string, unknown> }): string {
  if (s.tool === 'statute_lookup') return `Read ${String(s.args?.ref ?? 'the statute')}`
  if (s.tool === 'statute_search') return `Searched the Act: "${String(s.args?.query ?? '')}"`
  if (s.tool === 'limitation_check') return 'Calculated the time limit'
  if (s.tool === 'date_diff') return 'Counted days between dates'
  if (s.tool === 'caselaw_search') return `Searched High Court rulings: "${String(s.args?.query ?? '')}"`
  if (s.tool === 'record_lookup') return 'Looked up a fact in the record'
  if (s.tool) return `Used ${s.tool}`
  if (s.stage === 'plan') return 'Planned which rules and dates to check'
  if (s.stage === 'precondition_check' && s.defect) return `Checked: ${DEFECTS[s.defect]?.title ?? s.defect}`
  if (s.stage === 'precondition_check') return 'Model checked the remaining points'
  if (s.stage === 'verify') return 'Verified the evidence'
  if (s.stage === 'handoff') return 'Decided whether a professional should take over'
  return s.stage
}
