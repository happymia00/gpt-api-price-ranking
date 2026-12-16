import { fetchText } from "./pricing.mjs";

// Reference-only offers. Only renew a check when the source still contains the relevant terms.
const offers = [
  ["DeepSeek China", "https://api-docs.deepseek.com/zh-cn/quick_start/pricing/", "¥2 / 8", "¥1 / 4", "CNY list", /缓存未命中.{0,12}空闲时段 1元.{0,12}高峰时段 2元.*百万tokens输出 空闲时段 4元.{0,12}高峰时段 8元/],
  ["Tencent TokenHub", "https://cloud.tencent.com/document/product/1823/130055/", "¥2 / 8", "¥1 / 4", "Rolling alias", /1214.{0,80}空闲时段 1 4 0\.02.{0,20}高峰时段 2 8 0\.04/],
  ["Qiniu MaaS", "https://www-2020-source-ssr.qiniu.com/ai/model/deepseek/deepseek-v4.1-flash-1214", "¥2 / 8", "¥1 / 4", "CNY list", /高峰价格 闲时价格.*非缓存输入 0\.002 元 \/ K 0\.001 元 \/ K 输出 0\.008 元 \/ K 0\.004 元 \/ K/],
  ["Brioi", "https://brioi.com/models/deepseek-v4-1-flash-1214/", "Unconfirmed", "From ¥0.35 / 1.40", "Starting tier", /1214 API 价格.{0,20}¥0\.35 \/ ¥1\.40 起.*峰谷时段/],
  ["Vercel · Boundless", "https://vercel.com/ai-gateway/models/deepseek/deepseek-v4.1-flash-1214", "$0.10 / 0.29", null, "Specific route", /\$0\.10 \/ \$0\.29 per 1M Through Boundless/],
  ["B.AI", "https://docs.b.ai/zh-Hans/llmservice/promotions-and-pricing-notices/", "50% off · subject to limits", null, "Promotion", /Flash（1017 \/ 1214） 查看模型详情 限时折扣 5 折/],
  ["VibeToken", "https://vibetoken.cn/models/deepseek/deepseek-v4-1-flash-1214", "50% off · time basis unclear", null, "Discount", /1214 的输入、输出和缓存输入统一按刊例价低 50%/],
  ["GogoAPI", "https://www.v2ex.com/t/1264723", "¥0.60 / 2.40 · time basis unclear", null, "Community", /1214.{0,30}输入¥0\.60\/输出¥2\.40/],
  ["Jiji API", "https://www.v2ex.com/t/1264656", "52% off · time basis unclear", null, "Community", /1214.{0,15}4\.8 折/],
  ["君の星辰", "https://linux.do/t/topic/3362167", "40% off each time band", null, "Special group · community", /官方六折，峰谷计费时间段和官方一致/],
  ["BeeMesh", "https://www.v2ex.com/t/1264800", "Off-peak tariff all day", null, "Community", /1214.{0,20}全天闲时价/],
  ["Volcano Ark", "https://console.volcengine.com/ark/region:cn-beijing/docs/agent-plan-personal-model-discount", "0.75 plan multiplier", null, "Coding plan", /1214.{0,100}模型抵扣系数为 0\.75/],
  ["Alibaba Bailian", "https://www.alibabacloud.com/help/zh/model-studio/token-plan-product-updates", "50% off at night", null, "Token Plan", /1214.{0,75}限时夜间五折/],
];

export async function references(seed,saved) {
  return (await Promise.all(offers.map(async ([provider,source,peak,low,label,pattern])=>{
    const html = await fetchText(source).catch(()=>"");
    const body = html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi," ").replace(/<[^>]*>/g," ").replace(/\s+/g," ");
    if (body.includes("1214") && pattern.test(body))
      return {provider,source,peak,low,label,checkedAt:new Date().toISOString()};
    const old = [saved,seed].flatMap(d=>d?.references||[]).filter(r=>r.source===source && r.provider===provider)
      .sort((a,b)=>Date.parse(b.checkedAt)-Date.parse(a.checkedAt))[0];
    if(old) return {...old,retained:true};
    console.warn("No reference check",provider);
  }))).filter(Boolean);
}
