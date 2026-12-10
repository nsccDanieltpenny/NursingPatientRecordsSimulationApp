// shared MAR display helpers

// patient allergies text, or null when there are none ("N/A", "None", "NKA", "NKDA" or empty)
export const allergyText = (allergies) => {
  const a = (allergies ?? "").trim();
  return !a || /^(n\/?a|none|nka|nkda|no known allergies)$/i.test(a) ? null : a;
};
