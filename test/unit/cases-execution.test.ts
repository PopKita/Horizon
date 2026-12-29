import assert from "node:assert/strict";
import { it } from "node:test";
import { executionReason, hasChainConflict } from "../../frontend/features/cases/execution.js";

it("keeps manual and unsupported cases out of the review queue", () => {
  const snapshot = { platforms: ["Chrome"], steps: [{ action: "删除示例记录" }] };
  assert.equal(executionReason({ ...snapshot, mode: "人工" }, "Chrome"), "仅人工执行");
  assert.equal(executionReason({ ...snapshot, mode: "复核" }, "Edge"), "平台不适用");
  assert.equal(executionReason({ ...snapshot, mode: "AI" }, "Chrome"), "需确认");
  assert.equal(executionReason({ ...snapshot, mode: "复核", steps: [] }, "Chrome"), "需确认");
  assert.equal(executionReason({ ...snapshot, mode: "AI", steps: [{ action: "查询" }] }, "Chrome"), "");
});

it("requires every remaining item on the same platform to be blocked after failure or exclusion", () => {
  for (const result of ["失败", "阻塞"]) {
    const chain = [{ platform: "Chrome", result }, { platform: "Edge", result: "通过" }, { platform: "Chrome", result: "阻塞" }];
    assert.equal(hasChainConflict(chain), false);
    assert.equal(hasChainConflict([...chain, { platform: "Chrome", result: "通过" }]), true);
    assert.equal(hasChainConflict([...chain, { platform: "Chrome", result: "失败" }]), true);
  }
});
