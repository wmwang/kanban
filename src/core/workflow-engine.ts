import type { RuntimeBoardCard, RuntimeBoardData, RuntimeStepAction, RuntimeWorkflowStep } from "./api-contract";

export type StepTriggerType = "on_enter" | "on_exit" | "on_turn_start" | "on_turn_complete";

export interface WorkflowContext {
	board: RuntimeBoardData;
	autoStartAgent?: (cardId: string) => void;
	autoStartTriggered?: boolean;
	startedAgents?: string[];
}

/**
 * WorkflowEngine 類別，負責解析工作流步驟與執行對應的 Actions。
 */
export class WorkflowEngine {
	private activeTriggers = new Set<string>();

	/**
	 * 觸發工作流步驟事件的處理器
	 * @param cardId 卡片 ID
	 * @param trigger 觸發類型：on_enter 或 on_exit
	 * @param context 包含 board 狀態與選填回標的執行上下文
	 * @param stepId 選擇性指定步驟 ID，若未指定則從卡片或 column 自動推導
	 * @param depth 遞迴深度，避免 action 觸發無限循環
	 */
	public handleTrigger(cardId: string, trigger: StepTriggerType, context: any, stepId?: string, depth = 0): void {
		const ctx = context as WorkflowContext;
		if (!ctx || !ctx.board) {
			return;
		}
		const board = ctx.board;

		// 1. 取得當前啟用的工作流
		if (!board.activeWorkflowId || !board.workflows) {
			return;
		}
		const workflow = board.workflows.find((w) => w.id === board.activeWorkflowId);
		if (!workflow) {
			return;
		}

		// 2. 尋找目標步驟
		let targetStep: RuntimeWorkflowStep | undefined;
		if (stepId) {
			targetStep = workflow.steps.find((s) => s.id === stepId);
		} else {
			// 從卡片當前狀態推導
			const cardLoc = this.findCardLocation(board, cardId);
			if (cardLoc) {
				const currentStepId = cardLoc.card.currentStepId;
				if (currentStepId) {
					targetStep = workflow.steps.find((s) => s.id === currentStepId);
				} else {
					// 根據 columnId 推導
					targetStep = workflow.steps.find((s) => s.columnId === cardLoc.columnId);
				}
			}
		}

		if (!targetStep || !targetStep.events) {
			return;
		}

		// 防重入保護
		const triggerKey = `${cardId}:${targetStep.id}:${trigger}`;
		if (this.activeTriggers.has(triggerKey)) {
			return;
		}
		this.activeTriggers.add(triggerKey);

		try {
			// 3. 取得要執行的 Actions
			let actions: RuntimeStepAction[] | undefined;
			if (trigger === "on_enter") {
				actions = targetStep.events.on_enter;
			} else if (trigger === "on_exit") {
				actions = targetStep.events.on_exit;
			} else if (trigger === "on_turn_start") {
				actions = targetStep.events.on_turn_start;
			} else if (trigger === "on_turn_complete") {
				actions = targetStep.events.on_turn_complete;
			}

			if (!actions || actions.length === 0) {
				return;
			}

			// 4. 依序執行 Actions
			for (const action of actions) {
				this.executeAction(board, cardId, action, ctx, depth);
			}
		} finally {
			this.activeTriggers.delete(triggerKey);
		}
	}

	private executeAction(
		board: RuntimeBoardData,
		cardId: string,
		action: RuntimeStepAction,
		context: WorkflowContext,
		depth: number,
	): void {
		const cardLoc = this.findCardLocation(board, cardId);
		if (!cardLoc) {
			return;
		}
		const card = cardLoc.card;

		switch (action.type) {
			case "enable_plan_mode":
				card.startInPlanMode = true;
				card.updatedAt = Date.now();
				break;

			case "disable_plan_mode":
				card.startInPlanMode = false;
				card.updatedAt = Date.now();
				break;

			case "auto_start_agent":
				context.autoStartTriggered = true;
				if (!context.startedAgents) {
					context.startedAgents = [];
				}
				if (!context.startedAgents.includes(cardId)) {
					context.startedAgents.push(cardId);
				}
				if (typeof context.autoStartAgent === "function") {
					context.autoStartAgent(cardId);
				}
				break;

			case "move_to_step":
				if (action.targetStepId) {
					this.moveCardToStep(board, cardId, action.targetStepId, context, depth);
				}
				break;

			case "move_to_next":
				this.moveCardToNext(board, cardId, context, depth);
				break;

			default:
				// 未知 action，不做處理
				break;
		}
	}

	private moveCardToNext(board: RuntimeBoardData, cardId: string, context: WorkflowContext, depth: number): void {
		if (!board.activeWorkflowId || !board.workflows) {
			return;
		}
		const workflow = board.workflows.find((w) => w.id === board.activeWorkflowId);
		if (!workflow) {
			return;
		}

		const cardLoc = this.findCardLocation(board, cardId);
		if (!cardLoc) {
			return;
		}

		const currentStepId = cardLoc.card.currentStepId || this.findStepIdByColumnId(board, cardLoc.columnId);
		if (!currentStepId) {
			return;
		}

		const stepIndex = workflow.steps.findIndex((s) => s.id === currentStepId);
		if (stepIndex === -1 || stepIndex >= workflow.steps.length - 1) {
			// 沒有下一個步驟
			return;
		}

		const nextStep = workflow.steps[stepIndex + 1];
		if (nextStep) {
			this.moveCardToStep(board, cardId, nextStep.id, context, depth);
		}
	}

	private moveCardToStep(
		board: RuntimeBoardData,
		cardId: string,
		targetStepId: string,
		context: WorkflowContext,
		depth: number,
	): void {
		if (depth > 5) {
			console.warn("WorkflowEngine: Maximum action execution depth exceeded.");
			return;
		}

		if (!board.activeWorkflowId || !board.workflows) {
			return;
		}
		const workflow = board.workflows.find((w) => w.id === board.activeWorkflowId);
		if (!workflow) {
			return;
		}

		const targetStep = workflow.steps.find((s) => s.id === targetStepId);
		if (!targetStep) {
			return;
		}

		const cardLoc = this.findCardLocation(board, cardId);
		if (!cardLoc) {
			return;
		}
		const card = cardLoc.card;
		const sourceColumnId = cardLoc.columnId;
		const targetColumnId = targetStep.columnId;

		// 1. 如果目標 Column 與卡片當前 Column 相同
		if (sourceColumnId === targetColumnId) {
			const oldStepId = card.currentStepId;
			if (oldStepId !== targetStepId) {
				// 觸發舊步驟的 on_exit
				if (oldStepId) {
					this.handleTrigger(cardId, "on_exit", context, oldStepId, depth + 1);
				}

				// 更新卡片步驟資訊
				card.currentStepId = targetStepId;
				card.updatedAt = Date.now();
				if (!card.workflowHistory) {
					card.workflowHistory = [];
				}
				card.workflowHistory.push({
					stepId: targetStepId,
					timestamp: Date.now(),
					action: "enter",
				});

				// 觸發新步驟的 on_enter
				this.handleTrigger(cardId, "on_enter", context, targetStepId, depth + 1);
			}
			return;
		}

		// 2. 如果目標 Column 不同，執行跨 Column 搬移
		const oldStepId = card.currentStepId || this.findStepIdByColumnId(board, sourceColumnId);
		if (oldStepId) {
			this.handleTrigger(cardId, "on_exit", context, oldStepId, depth + 1);
		}

		// 從原本 Column 移出卡片
		for (const col of board.columns) {
			if (col.id === sourceColumnId) {
				col.cards = col.cards.filter((c) => c.id !== cardId);
			}
		}

		// 放入新的 Column 中
		for (const col of board.columns) {
			if (col.id === targetColumnId) {
				card.currentStepId = targetStepId;
				card.updatedAt = Date.now();
				if (!card.workflowHistory) {
					card.workflowHistory = [];
				}
				card.workflowHistory.push({
					stepId: targetStepId,
					timestamp: Date.now(),
					action: "enter",
				});

				if (targetColumnId === "trash") {
					col.cards.unshift(card);
				} else {
					col.cards.push(card);
				}
			}
		}

		// 觸發新步驟的 on_enter
		this.handleTrigger(cardId, "on_enter", context, targetStepId, depth + 1);
	}

	private findCardLocation(
		board: RuntimeBoardData,
		cardId: string,
	): { card: RuntimeBoardCard; columnId: string } | null {
		for (const column of board.columns) {
			const card = column.cards.find((c) => c.id === cardId);
			if (card) {
				return { card, columnId: column.id };
			}
		}
		return null;
	}

	private findStepIdByColumnId(board: RuntimeBoardData, columnId: string): string | undefined {
		if (!board.activeWorkflowId || !board.workflows) {
			return undefined;
		}
		const workflow = board.workflows.find((w) => w.id === board.activeWorkflowId);
		if (!workflow) {
			return undefined;
		}
		const step = workflow.steps.find((s) => s.columnId === columnId);
		return step?.id;
	}
}
