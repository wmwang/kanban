import type { RuntimeWorkflowTemplate } from "./api-contract";

/**
 * 後端內建的唯讀 Workflow 模板
 */
export const DEFAULT_WORKFLOW_TEMPLATES: RuntimeWorkflowTemplate[] = [
	{
		id: "default-kanban",
		name: "預設看板",
		description: "傳統的四欄式看板工作流，相容舊有欄位",
		steps: [
			{
				id: "backlog",
				name: "待辦事項",
				columnId: "backlog",
			},
			{
				id: "in_progress",
				name: "進行中",
				columnId: "in_progress",
			},
			{
				id: "review",
				name: "評審中",
				columnId: "review",
			},
			{
				id: "trash",
				name: "已完成",
				columnId: "trash",
			},
		],
	},
	{
		id: "plan-and-build",
		name: "規劃與建置",
		description: "適合需要先進行規劃、確認後再實作的開發工作流",
		steps: [
			{
				id: "backlog",
				name: "規劃中",
				columnId: "backlog",
				events: {
					on_enter: [{ type: "enable_plan_mode" }],
				},
			},
			{
				id: "in_progress",
				name: "實作中",
				columnId: "in_progress",
				events: {
					on_enter: [{ type: "disable_plan_mode" }, { type: "auto_start_agent" }],
				},
			},
			{
				id: "review",
				name: "程式碼審查",
				columnId: "review",
			},
			{
				id: "trash",
				name: "已發佈",
				columnId: "trash",
			},
		],
	},
	{
		id: "quick-bug-fix",
		name: "快速 Bug 修正",
		description: "適用於快速排查與修復 Bug 的工作流，略過規劃直接實作",
		steps: [
			{
				id: "backlog",
				name: "待修復",
				columnId: "backlog",
				events: {
					on_enter: [{ type: "disable_plan_mode" }],
				},
			},
			{
				id: "in_progress",
				name: "修復中",
				columnId: "in_progress",
				events: {
					on_enter: [{ type: "auto_start_agent" }],
				},
			},
			{
				id: "review",
				name: "驗證中",
				columnId: "review",
			},
			{
				id: "trash",
				name: "已修復",
				columnId: "trash",
			},
		],
	},
	{
		id: "openspec-sdd",
		name: "OpenSpec SDD",
		description: "遵循 Fission-AI OpenSpec 規範的規格驅動開發工作流，整合提案規劃、實作套用、驗證與規格歸檔",
		steps: [
			{
				id: "openspec-proposal",
				name: "SDD 提案 (Proposal)",
				columnId: "backlog",
				events: {
					on_enter: [{ type: "enable_plan_mode" }],
				},
				promptHint:
					"請依據 OpenSpec 規範定義此變更提案：\n1. 為什麼要做這項修改 (Why)？\n2. 具體修改細節與影響範圍 (What)？\n3. 準備執行的具體任務清單 (How)？\n4. 修改涉及的關鍵檔案與 API。",
			},
			{
				id: "openspec-apply",
				name: "SDD 實作 (Apply)",
				columnId: "in_progress",
				events: {
					on_enter: [{ type: "disable_plan_mode" }, { type: "auto_start_agent" }],
				},
				promptHint: "請 Agent 根據已批准的 SDD 提案，逐步執行程式碼實作與變更套用。",
			},
			{
				id: "openspec-verify",
				name: "SDD 驗證 (Verify)",
				columnId: "review",
			},
			{
				id: "openspec-archive",
				name: "SDD 歸檔 (Archive)",
				columnId: "trash",
			},
		],
	},
];
