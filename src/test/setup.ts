import "@testing-library/jest-dom";

// jsdom does not implement Web Animations; UI SDK uses this browser API when
// components unmount. The test environment has no running animations.
if (!Element.prototype.getAnimations) {
  Element.prototype.getAnimations = () => [];
}

// jsdom does not implement ElementInternals either; the UI SDK form controls ask
// for it in their constructor.
if (!HTMLElement.prototype.attachInternals) {
  HTMLElement.prototype.attachInternals = () => ({
    form: null, labels: [], validity: {}, validationMessage: "", willValidate: false,
    setValidity: () => {}, setFormValue: () => {}, checkValidity: () => true, reportValidity: () => true,
  }) as unknown as ElementInternals;
}

Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => {},
  }),
});
