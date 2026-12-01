// Combo Plan / Sub plan grouping for the recharge windows.
//
// Plan     = combos of the same type whose names match without the duration,
//            e.g. "POL_HomeFi-30M + TELUGU SD"
// Sub plan = one combo of that plan: its duration (1 / 3 / 6 / 12 months) at its combined price
//
// The plan's name: the server's plan_name when the combo has one (combo plan groups), else the
// combo name without its duration ("POL_HomeFi-30M + TELUGU SD-3 Month" -> "POL_HomeFi-30M + TELUGU SD").

const DURATION_TAIL = /[\s_\-–]*\d+\s*(months?|mnths?|days?|years?|yrs?|yearly|half\s*yearly)\s*$/i;

const norm = (t) => String(t || '').toLowerCase().replace(/[\s_\-–+]+/g, ' ').trim();

// same combo type + same name without the duration = one Plan (an OTT combo's OTT package can
// differ per duration: "Power Plus Yearly" / "Half Yearly")
export const comboPlanKey = (c) => (c.plan_group_id
  ? `g${c.plan_group_id}`
  : `${c.combo_type || 'iptv'}|${norm(comboPlanName(c))}`);

export function comboPlanName(c) {
  if (c.plan_name) return c.plan_name;
  const stripped = String(c.combo_name || '').replace(DURATION_TAIL, '').trim();
  if (stripped) return stripped;
  return [c.internet?.plan_name, c.iptv?.plan_name, c.ott?.plan_name].filter(Boolean).join(' + ');
}

const daysOf = (c) => Number(c.internet?.validity || c.validity || 0);

export const comboDurationLabel = (c) => {
  const m = Number(c.months || 0);
  if (m > 1) return `${m} Months`;
  if (m === 1 || daysOf(c) === 30) return '1 Month';
  if (c.internet?.sub_plan_name) return c.internet.sub_plan_name;
  return daysOf(c) ? `${daysOf(c)} days` : 'Combo';
};

/** [{ key, name, combos: [...] (shortest first), allowed: n }] in the order the combos came. */
export const groupCombos = (combos = []) => {
  const map = new Map();
  combos.forEach((c) => {
    const k = comboPlanKey(c);
    if (!map.has(k)) map.set(k, { key: k, name: comboPlanName(c), combos: [] });
    map.get(k).combos.push(c);
  });
  return [...map.values()].map((g) => ({
    ...g,
    combos: g.combos.sort((a, b) => daysOf(a) - daysOf(b) || Number(a.price) - Number(b.price)),
    allowed: g.combos.filter((c) => c.allowed !== false).length,
  }));
};
