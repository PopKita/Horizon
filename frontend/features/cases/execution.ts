interface CaseSnapshot {
  mode: "AI" | "人工" | "复核";
  platforms: readonly string[];
  steps: readonly { action: string }[];
}

export function executionReason(item: CaseSnapshot, platform: string): string {
  if (!item.platforms.includes(platform)) return "平台不适用";
  if (item.mode === "人工") return "仅人工执行";
  if (item.mode === "复核" || item.steps.some(step => /删除|支付|发布|清空|付款/.test(step.action))) return "需确认";
  return "";
}

/** Check in plan order, including blocked items omitted from the exported tasks. */
export function hasChainConflict(results: readonly { platform: string; result: string }[]): boolean {
  const blocked = new Set<string>();
  for (const { platform, result } of results) {
    if (blocked.has(platform) && result !== "阻塞") return true;
    if (result !== "通过") blocked.add(platform);
  }
  return false;
}
