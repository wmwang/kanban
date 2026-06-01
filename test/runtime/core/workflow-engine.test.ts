import { describe, expect, it } from "vitest";
import type { RuntimeBoardData } from "../../../src/core/api-contract";
import { addTaskToColumn, moveTaskToColumn } from "../../../src/core/task-board-mutations";
import { WorkflowEngine } from "../../../src/core/workflow-engine";

function createBoardWithWorkflow(): RuntimeBoardData {
	return {
		columns: [
			{ id: "backlog", title: "Backlog", cards: [] },
			{ id: "in_progress", title: "In Progress", cards: [] },
			{ id: "review", title: "Review", cards: [] },
			{ id: "trash", title: "Done", cards: [] },
		],
		dependencies: [],
		activeWorkflowId: "test-flow",
		workflows: [
			{
				id: "test-flow",
				name: "測試工作流",
				steps: [
					{
						id: "step-1",
						name: "待辦步驟",
						columnId: "backlog",
						events: {
							on_exit: [{ type: "enable_plan_mode" }],
						},
					},
					{
						id: "step-2",
						name: "進行中步驟",
						columnId: "in_progress",
						events: {
							on_enter: [{ type: "disable_plan_mode" }, { type: "auto_start_agent" }],
							on_exit: [{ type: "move_to_next" }],
							on_turn_start: [{ type: "enable_plan_mode" }],
							on_turn_complete: [{ type: "move_to_next" }],
						},
					},
					{
						id: "step-3",
						name: "評審步驟",
						columnId: "review",
						events: {
							on_enter: [{ type: "move_to_step", targetStepId: "step-4" }],
						},
					},
					{
						id: "step-4",
						name: "完成步驟",
						columnId: "trash",
						events: {
							on_enter: [{ type: "enable_plan_mode" }],
						},
					},
				],
			},
		],
	};
}

describe("WorkflowEngine 與 TaskBoardMutations 整合測試", () => {
	it("應該在卡片移動時正確執行 on_exit 與 on_enter 事件", () => {
		// 1. 初始化一個帶有工作流的看板，並新增一張卡片在 backlog
		let board = createBoardWithWorkflow();
		const result = addTaskToColumn(
			board,
			"backlog",
			{
				taskId: "task-123",
				prompt: "測試工作流卡片",
				baseRef: "main",
				startInPlanMode: false,
			},
			() => "task-123",
		);
		board = result.board;

		// 初始化卡片步驟資訊為 step-1
		const col = board.columns.find((c) => c.id === "backlog");
		const card = col?.cards.find((c) => c.id === "task-123");
		if (card) {
			card.currentStepId = "step-1";
		}

		// 2. 將卡片從 backlog 移動到 in_progress
		const moveResult = moveTaskToColumn(board, "task-123", "in_progress");
		expect(moveResult.moved).toBe(true);
		board = moveResult.board;

		const updatedCard = moveResult.task;
		expect(updatedCard).not.toBeNull();
		// 因為在進入 step-2 時觸發了 disable_plan_mode，所以 startInPlanMode 應該為 false
		expect(updatedCard?.startInPlanMode).toBe(false);
		expect(updatedCard?.currentStepId).toBe("step-2");

		// 驗證歷史紀錄
		expect(updatedCard?.workflowHistory).toBeDefined();
		expect(updatedCard?.workflowHistory?.length).toBeGreaterThan(0);
		const enterStep2 = updatedCard?.workflowHistory?.find((h) => h.stepId === "step-2" && h.action === "enter");
		expect(enterStep2).toBeDefined();
	});

	it("應該在 exit 進行中步驟時觸發自動移至下一個步驟，並進一步觸發移至完成步驟", () => {
		// 1. 初始化並放置一個卡片在 in_progress
		let board = createBoardWithWorkflow();
		const result = addTaskToColumn(
			board,
			"in_progress",
			{
				taskId: "task-456",
				prompt: "測試卡片二",
				baseRef: "main",
				startInPlanMode: false,
			},
			() => "task-456",
		);
		board = result.board;

		// 設當前步驟為 step-2 (in_progress)
		const col = board.columns.find((c) => c.id === "in_progress");
		const card = col?.cards.find((c) => c.id === "task-456");
		if (card) {
			card.currentStepId = "step-2";
		}

		// 2. 模擬移動卡片移出 in_progress（例如手動移至 review）
		// 這會觸發 step-2 的 on_exit（即 move_to_next -> 移動到 step-3）
		// 進入 step-3 時，又會觸發 step-3 的 on_enter（即 move_to_step "step-4" -> 移動到 step-4 / trash）
		// 進入 step-4 時，觸發 step-4 的 on_enter（即 enable_plan_mode）
		const moveResult = moveTaskToColumn(board, "task-456", "review");
		expect(moveResult.moved).toBe(true);
		board = moveResult.board;

		// 卡片最終應該在 trash Column 中
		const trashColumn = board.columns.find((c) => c.id === "trash");
		const finalCard = trashColumn?.cards.find((c) => c.id === "task-456");
		expect(finalCard).toBeDefined();
		expect(finalCard?.currentStepId).toBe("step-4");

		// 且因為進入 step-4 時觸發了 enable_plan_mode，所以 startInPlanMode 應該為 true
		expect(finalCard?.startInPlanMode).toBe(true);

		// 驗證歷史紀錄是否按順序進入各步驟
		const history = finalCard?.workflowHistory || [];
		const actions = history.map((h) => `${h.stepId}:${h.action}`);

		expect(actions).toContain("step-3:enter");
		expect(actions).toContain("step-4:enter");
	});

	it("應該在觸發 on_turn_start 時，正確執行對應的 actions", () => {
		let board = createBoardWithWorkflow();
		const result = addTaskToColumn(
			board,
			"in_progress",
			{
				taskId: "task-789",
				prompt: "測試 on_turn_start 卡片",
				baseRef: "main",
				startInPlanMode: false,
			},
			() => "task-789",
		);
		board = result.board;

		const card = board.columns.find((c) => c.id === "in_progress")?.cards.find((c) => c.id === "task-789");
		if (card) {
			card.currentStepId = "step-2";
		}

		const engine = new WorkflowEngine();
		const context = { board };
		engine.handleTrigger("task-789", "on_turn_start", context);

		const updatedCard = board.columns.find((c) => c.id === "in_progress")?.cards.find((c) => c.id === "task-789");
		// 進入 on_turn_start 時觸發了 enable_plan_mode，所以 startInPlanMode 應該為 true
		expect(updatedCard?.startInPlanMode).toBe(true);
	});

	it("應該在觸發 on_turn_complete 時，正確執行自動移至下一步驟的 actions", () => {
		let board = createBoardWithWorkflow();
		const result = addTaskToColumn(
			board,
			"in_progress",
			{
				taskId: "task-999",
				prompt: "測試 on_turn_complete 卡片",
				baseRef: "main",
				startInPlanMode: false,
			},
			() => "task-999",
		);
		board = result.board;

		const card = board.columns.find((c) => c.id === "in_progress")?.cards.find((c) => c.id === "task-999");
		if (card) {
			card.currentStepId = "step-2";
		}

		const engine = new WorkflowEngine();
		const context = { board };
		engine.handleTrigger("task-999", "on_turn_complete", context);

		// 卡片最終應該被 move_to_next 移動到 step-3 (review)，進而觸發 step-3 的 on_enter (move_to_step step-4 / trash)
		// 所以最終卡片應該要在 trash 且 currentStepId 為 step-4
		const trashColumn = board.columns.find((c) => c.id === "trash");
		const finalCard = trashColumn?.cards.find((c) => c.id === "task-999");
		expect(finalCard).toBeDefined();
		expect(finalCard?.currentStepId).toBe("step-4");
	});
});
