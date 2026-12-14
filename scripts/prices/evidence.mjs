const scopeRules = [
  [/个人|personal|testing only|subscription/i, 'Personal or subscription tier'],
  [/会员|membership|member[- ]only|会员档/i, 'Membership tier'],
  [/estimated prepaid credit conversion/i, 'Estimated prepaid credit rate'],
  [/minimum per-request charge/i, 'Minimum request charge'],
  [/促销|促銷|promo|first top.up|coupon|bonus/i, 'Promotional rate'],
  [/起价|可用卖家|回退|starting|marketplace/i, 'Marketplace starting rate'],
  [/^low-cost$|^balanced$|^stable$|^official$/i, 'Selected routing tier'],
  [/async|batch|per.image/i, 'Different billing or delivery mode']
];

export function quoteCondition(note, reported = false) {
  return scopeRules.find(([pattern]) => pattern.test(note ?? ''))?.[1] ??
    (reported ? 'Directory or independent listing' : '');
}
