// The words the site's own code writes, in every language the site serves.
//
// Page copy lives in content/*.json. Everything else a visitor reads comes
// from here: a tool's labels, buttons, placeholders, progress and result
// states, error messages and their fixes, aria-labels, the header's and the
// footer's own words. A component never writes a sentence inline.
//
// How a page uses it: the page (a server component) knows its language
// (the resolved locale's code, or siteConfig.language) and passes
// `uiStringsFor(language)` to its "use client" tool as a prop; the tool
// renders `t.someKey`. This module imports nothing, so a client component
// that does import it ships only these strings, never lib/site-config.json.
// A new language is then a data change: add its entry below and its pages
// under /{code}/, and no component changes.
//
// The site's to write and extend: the starter ships it empty.

/** Every string the site's code uses, in the primary language. */
const primary = {
  // --- chrome ---
  skipToContent: "Skip to content",
  menuOpen: "Menu",
  menuClose: "Close menu",
  freeBadge: "Free",
  headerCta: "Clean a recording",
  menuLabel: "Menu",
  closingAria: "Back to the tool",
  faqTitle: "Questions people ask before cleaning a recording",
  closingTitle: "Ready to hear the difference?",
  closingLine: "Drop in your recording, clean it, compare both versions, then download the cleaned WAV. Everything runs on your device.",

  // --- tool: input ---
  dropTitle: "Drop a voice recording here",
  dropSubtitle: "or pick a file: MP3, WAV, M4A, FLAC, OGG, WebM, MP4, up to 100 MB",
  statFormatValue: "48 kHz mono WAV",
  savedAsValue: "cleaned-recording.wav",
  chooseFile: "Choose file",
  changeFile: "Replace",
  fileLoaded: "Ready to clean:",
  fileDuration: "Length",
  fileSize: "Size",
  fileFormat: "Format",
  fileChannels: "Channels",

  // --- tool: primary button states ---
  primaryNotReady: "Choose a recording first",
  primaryReady: "Remove the noise",
  primaryWorking: "Cleaning… {percent}%",
  primaryRetry: "Try again",

  // --- tool: privacy + model notes (one hint line each) ---
  privacyLine: "Cleaned on your device — nothing leaves your browser.",
  modelNote: "First run downloads the noise model (~0.2 MB).",

  // --- tool: strength slider ---
  strengthLabel: "Strength",
  strengthHelp: "Lower keeps more of the original voice; 100% removes the most noise.",

  // --- tool: progress stages ---
  stageModel: "Loading the noise model",
  stageRead: "Reading your recording",
  stageDenoise: "Removing the noise",
  stageWrite: "Writing the cleaned WAV",
  progressLabel: "Cleaning progress",

  // --- tool: result ---
  resultTitle: "Cleaned recording",
  resultStateDone: "Noise removed",
  beforeLabel: "Before",
  afterLabel: "After",
  playOriginal: "Play the original recording",
  playCleaned: "Play the cleaned recording",
  pause: "Pause",
  seek: "Seek within this recording",
  download: "Download cleaned WAV",
  reset: "Start over",
  statNoiseRemoved: "Noise removed",
  statLength: "Length",
  statFormat: "Format",
  statSavedAs: "Saved as",
  waveformOriginal: "Waveform of the original recording",
  waveformCleaned: "Waveform of the cleaned recording",

  // --- tool: errors ---
  errorTooLarge: "This file is over 100 MB. Trim it first, or clean a shorter stretch.",
  errorType: "That file is not an audio or video recording. Try MP3, WAV, M4A, FLAC, OGG, WebM or MP4.",
  errorDecode: "This recording could not be opened. It may be damaged or use a rare codec. Try MP3 or WAV.",
  errorModel: "The noise model could not be loaded. Check your connection and try again.",
  sampleLabel: "No file handy? Try a noisy sample",
  sampleBusy: "Making the sample…",
  sampleHint: "Demo only: this built-in noisy recording is not your file. It runs here on its own and the cleaned result appears below.",
  errorSample: "The sample could not be made in this browser. Check your connection and try again, or choose your own file.",
  errorUnknown: "Cleaning failed. Try again with the same file.",

  // --- tool: audio invert (polarity) ---
  invDropTitle: "Drop an audio file here",
  invDropSubtitle: "or pick a file: MP3, WAV, M4A, FLAC, OGG, WebM, MP4 — polarity flipped locally, up to 100 MB",
  invErrorTooLarge: "This file is over 100 MB. Trim it first, or invert a shorter stretch.",
  invErrorType: "That file is not an audio file. Try MP3, WAV, M4A, FLAC, OGG, WebM or MP4.",
  invErrorDecode: "This recording could not be opened. It may be damaged or use a rare codec. Try MP3 or WAV.",
  invPrimaryNotReady: "Choose an audio file first",
  invPrimaryReady: "Invert the audio",
  invPrimaryAgain: "Invert again",
  invWorking: "Inverting…",
  invResultTitle: "Inverted audio",
  invSameLoudness: "Inverting polarity flips every sample's sign: the wave is mirrored, the loudness and the sound stay the same.",
  invOriginalLabel: "Original",
  invInvertedLabel: "Inverted",
  invWaveOriginal: "Waveform of the original file",
  invWaveInverted: "Waveform of the polarity-inverted file",
  invPlayOriginal: "Play the original file",
  invPlayInverted: "Play the inverted file",
  invDownload: "Download inverted WAV",
  invPrivacy: "Flipped on your device — nothing leaves your browser.",
  invSampleLabel: "No file handy? Try a sample",
  invSampleBusy: "Making the sample…",

  // --- contact form ---
  contactName: "Your name",
  contactEmail: "Email for the reply",
  contactMessage: "Your message",
  contactSend: "Send message",
  contactSending: "Sending…",
  contactOk: "Message stored. A reply goes to {email}.",
  contactFail: "The message could not be stored. Please try again.",
  contactInvalidEmail: "Please enter the email address the reply should go to.",

  // --- pricing (free-first) ---
  planFreeName: "Free",
  planFreePrice: "$0",
  planFreeTerms: "forever, no account",
  comingSoon: "Paid plans are coming soon",
  comingSoonNote: "Cloud cleaning and faster batch processing are on the way. The on-device cleaning on this page stays free.",
  billingMonthly: "Monthly",
  billingAnnual: "Yearly",
  billingSave: "Save 17% with yearly billing",
  recommended: "Recommended",
  checkoutCta: "Get {plan}",
  checkoutPack: "Buy the pack",
  cardTermsMonth: "Billed monthly · cancel anytime",
  cardTermsYear: "Billed yearly · cancel anytime",
  cardTermsPack: "Billed once · exports never expire",
  perMinutePack: "≈ $0.07 per cloud minute",
  pricePerMonth: "/mo",
  priceOnce: "once",
  legalTocLabel: "On this page",
  legalUpdated: "Last updated",
  checkoutPending: "Checkout is not connected yet. Every price above is the amount it will charge when the store opens.",
  compareTitle: "What each plan includes",
} satisfies Record<string, string>;

export type UiStringKey = keyof typeof primary;
export type UiStrings = Record<UiStringKey, string>;

/** Each secondary language, keyed by its locale code ("es", "pt"). Written
 * for that market, not translated word for word: its examples, units and
 * genres are the ones its visitors know. A key left out shows the primary
 * text, which QA reports on that locale's pages. */
const translations: Record<string, Partial<UiStrings>> = {
};

/** The strings of one language, the primary text filling any key it lacks. */
export function uiStringsFor(language: string): UiStrings {
  const code = (language || "").trim().toLowerCase();
  const own = translations[code] ?? translations[code.split("-")[0]] ?? {};
  return { ...primary, ...own } as UiStrings;
}

/** Fill "{name}" slots: formatMessage(t.toolErrorTooLarge, { limit: "50 MB" }). */
export function formatMessage(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (slot, name: string) => (name in values ? String(values[name]) : slot));
}

/** A number as this language writes it (1,234.5 or 1.234,5). */
export function formatNumber(value: number, language: string, options?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(language || "en", options).format(value);
}

/** A price in its own currency, as this language writes it (R$ 29,90, 9,99 €). */
export function formatPrice(amount: number, currency: string, language: string): string {
  return new Intl.NumberFormat(language || "en", { style: "currency", currency }).format(amount);
}
