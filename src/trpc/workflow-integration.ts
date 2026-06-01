import { createClineProviderService } from "../cline-sdk/cline-provider-service";
import type { ClineTaskSessionService } from "../cline-sdk/cline-task-session-service";
import type { RuntimeConfigState } from "../config/runtime-config";
import type { RuntimeBoardCard, RuntimeTaskSessionSummary } from "../core/api-contract";
import { isHomeAgentSessionId } from "../core/home-agent-session";
import { resolveTaskTitle } from "../core/task-title.js";
import type { StepTriggerType, WorkflowContext } from "../core/workflow-engine";
import { WorkflowEngine } from "../core/workflow-engine";
import { loadWorkspaceState, saveWorkspaceState } from "../state/workspace-state";
import { resolveAgentCommand } from "../terminal/agent-registry";
import type { TerminalSessionManager } from "../terminal/session-manager";
import { resolveTaskCwd } from "../workspace/task-worktree";

export interface WorkflowIntegrationDeps {
	loadScopedRuntimeConfig: (scope: { workspaceId: string; workspacePath: string }) => Promise<RuntimeConfigState>;
	getScopedTerminalManager: (scope: { workspaceId: string; workspacePath: string }) => Promise<TerminalSessionManager>;
	getScopedClineTaskSessionService: (scope: {
		workspaceId: string;
		workspacePath: string;
	}) => Promise<ClineTaskSessionService>;
	broadcastRuntimeWorkspaceStateUpdated: (workspaceId: string, workspacePath: string) => Promise<void> | void;
	broadcastRuntimeProjectsUpdated?: (preferredCurrentProjectId: string | null) => Promise<void> | void;
}

/**
 * 處理工作流事件觸發，執行對應的 Actions 並存檔與廣播狀態更新。
 */
export async function handleWorkflowTrigger(
	workspaceId: string,
	workspacePath: string,
	taskId: string,
	trigger: StepTriggerType,
	deps: WorkflowIntegrationDeps,
): Promise<void> {
	// 1. 載入目前 workspace 狀態
	const state = await loadWorkspaceState(workspacePath);
	const board = state.board;

	// 2. 尋找目標卡片
	let targetCard: RuntimeBoardCard | undefined;
	for (const col of board.columns) {
		const card = col.cards.find((c) => c.id === taskId);
		if (card) {
			targetCard = card;
			break;
		}
	}

	if (!targetCard) {
		return;
	}

	// 3. 建立 context 與 autoStartAgent callback
	const workflowContext: WorkflowContext = {
		board,
		autoStartAgent: (startCardId) => {
			// 執行非同步啟動，避免阻塞目前工作流的遞迴
			void triggerAutoStart(workspaceId, workspacePath, startCardId, deps).catch((err) => {
				console.error(`Workflow auto-start failed for card ${startCardId}:`, err);
			});
		},
	};

	// 4. 呼叫 WorkflowEngine
	const engine = new WorkflowEngine();
	engine.handleTrigger(taskId, trigger, workflowContext);

	// 5. 儲存變更後的 board 狀態
	const terminalManager = await deps.getScopedTerminalManager({ workspaceId, workspacePath });
	const sessions: Record<string, RuntimeTaskSessionSummary> = { ...state.sessions };
	for (const summary of terminalManager.listSummaries()) {
		sessions[summary.taskId] = summary;
	}

	await saveWorkspaceState(workspacePath, {
		board,
		sessions,
		expectedRevision: state.revision,
	});

	// 6. 廣播狀態更新
	void deps.broadcastRuntimeWorkspaceStateUpdated(workspaceId, workspacePath);
	if (deps.broadcastRuntimeProjectsUpdated) {
		void deps.broadcastRuntimeProjectsUpdated(workspaceId);
	}
}

/**
 * 自動啟動卡片的 Agent Session
 */
async function triggerAutoStart(
	workspaceId: string,
	workspacePath: string,
	cardId: string,
	deps: WorkflowIntegrationDeps,
): Promise<void> {
	const scope = { workspaceId, workspacePath };
	const state = await loadWorkspaceState(workspacePath);
	const board = state.board;

	let targetCard: RuntimeBoardCard | undefined;
	for (const col of board.columns) {
		const card = col.cards.find((c) => c.id === cardId);
		if (card) {
			targetCard = card;
			break;
		}
	}

	if (!targetCard) {
		throw new Error(`Auto start failed: Card ${cardId} not found.`);
	}

	const scopedRuntimeConfig = await deps.loadScopedRuntimeConfig(scope);
	const effectiveAgentId = targetCard.agentId ?? scopedRuntimeConfig.selectedAgentId;
	const useClinePath = effectiveAgentId === "cline";

	const taskCwd = isHomeAgentSessionId(cardId)
		? workspacePath
		: await resolveTaskCwd({
				cwd: workspacePath,
				taskId: cardId,
				baseRef: targetCard.baseRef,
				ensure: true,
			});

	if (useClinePath) {
		const clineProviderService = createClineProviderService();
		const hasTaskLevelClineSettingsOverride = targetCard.clineSettings !== undefined;
		const clineLaunchConfig = await clineProviderService.resolveLaunchConfig({
			providerIdOverride: targetCard.clineSettings?.providerId ?? undefined,
			modelIdOverride: targetCard.clineSettings?.modelId ?? undefined,
			...(hasTaskLevelClineSettingsOverride
				? {
						reasoningEffortOverride: targetCard.clineSettings?.reasoningEffort ?? null,
					}
				: {}),
		});

		const clineTaskSessionService = await deps.getScopedClineTaskSessionService(scope);
		const resolvedClineTitle = resolveTaskTitle(targetCard.title?.trim(), targetCard.prompt);

		await clineTaskSessionService.startTaskSession({
			taskId: cardId,
			cwd: taskCwd,
			prompt: targetCard.prompt,
			taskTitle: resolvedClineTitle.length > 0 ? resolvedClineTitle : undefined,
			images: targetCard.images,
			resumeFromTrash: false,
			providerId: clineLaunchConfig.providerId,
			modelId: clineLaunchConfig.modelId,
			mode: "act",
			startInPlanMode: targetCard.startInPlanMode,
			apiKey: clineLaunchConfig.apiKey,
			baseUrl: clineLaunchConfig.baseUrl,
			reasoningEffort: clineLaunchConfig.reasoningEffort,
		});
	} else {
		const resolvedConfig =
			effectiveAgentId !== scopedRuntimeConfig.selectedAgentId
				? { ...scopedRuntimeConfig, selectedAgentId: effectiveAgentId }
				: scopedRuntimeConfig;
		const resolved = resolveAgentCommand(resolvedConfig);
		if (!resolved) {
			throw new Error("No runnable agent command is configured.");
		}

		const terminalManager = await deps.getScopedTerminalManager(scope);
		await terminalManager.startTaskSession({
			taskId: cardId,
			agentId: resolved.agentId,
			binary: resolved.binary,
			args: resolved.args,
			autonomousModeEnabled: scopedRuntimeConfig.agentAutonomousModeEnabled,
			cwd: taskCwd,
			prompt: targetCard.prompt,
			images: targetCard.images,
			startInPlanMode: targetCard.startInPlanMode,
			resumeFromTrash: false,
			workspaceId: workspaceId,
		});
	}

	// 遞迴觸發啟動後的 on_turn_start 事件
	await handleWorkflowTrigger(workspaceId, workspacePath, cardId, "on_turn_start", deps);
}
