// Tells React that updates in these tests are wrapped in act().
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// An <iframe> in these tests never loads a page (the player tests render
// iframes pointing at the hosted player): nothing touches the network.
const happyDOM = (globalThis as { happyDOM?: { settings: { disableIframePageLoading: boolean } } }).happyDOM;
if (happyDOM) happyDOM.settings.disableIframePageLoading = true;
