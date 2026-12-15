// D-002: the app never says or implies "safe to swim". A denial ("this does not mean it is safe to swim") is allowed and useful.
// Pure function, unit-tested in tests/unit/e2e-helpers; the e2e specs use it on whole pages.

/** True when the text says something is safe to swim without a negation just before it. */
export const claimsSafeToSwim = (text: string): boolean =>
  [...text.matchAll(/safe (?:for|to) swim\w*/gi)].some((m) => {
    const before = text.slice(Math.max(0, m.index - 60), m.index);
    return !/(never|not|n't|no|cannot|can't)\W+(?:\w+\W+){0,6}$/i.test(before);
  });
