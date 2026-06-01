import yaml from "js-yaml";
import { ArrowDown, ArrowUp, Check, Download, Layers, Plus, Settings, Trash2, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { notifyError, showAppToast } from "@/components/app-toaster";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Dialog, DialogBody, DialogFooter, DialogHeader } from "@/components/ui/dialog";
import type { RuntimeWorkflowStep, RuntimeWorkflowTemplate } from "@/runtime/types";

// 內建唯讀模板 ID 清單，用以區分內建與自訂工作流
const READONLY_TEMPLATE_IDS = ["default-kanban", "plan-and-build", "quick-bug-fix"];

export function WorkflowConfigDialog({
	open,
	onOpenChange,
	activeWorkflowId,
	workflows,
	onSave,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	activeWorkflowId?: string;
	workflows: RuntimeWorkflowTemplate[];
	onSave: (updatedWorkflows: RuntimeWorkflowTemplate[], nextActiveWorkflowId?: string) => Promise<void>;
}): React.ReactElement {
	const [localWorkflows, setLocalWorkflows] = useState<RuntimeWorkflowTemplate[]>([]);
	const [localActiveId, setLocalActiveId] = useState<string>("");
	const [isSaving, setIsSaving] = useState(false);
	const fileInputRef = useRef<HTMLInputElement>(null);

	// 當 Dialog 開啟時，拷貝傳入的 workflows 到 local state
	useEffect(() => {
		if (open) {
			setLocalWorkflows(JSON.parse(JSON.stringify(workflows)));
			setLocalActiveId(activeWorkflowId || workflows[0]?.id || "");
		}
	}, [open, workflows, activeWorkflowId]);

	const currentWorkflow = localWorkflows.find((w) => w.id === localActiveId);
	const isReadonly = READONLY_TEMPLATE_IDS.includes(localActiveId);

	const handleSelectWorkflow = (id: string) => {
		setLocalActiveId(id);
	};

	const handleAddWorkflow = () => {
		const newId = `workflow-${Math.random().toString(36).slice(2, 9)}`;
		const newWf: RuntimeWorkflowTemplate = {
			id: newId,
			name: "新自訂工作流",
			description: "使用者建立的自訂工作流",
			steps: [
				{
					id: `step-${Math.random().toString(36).slice(2, 9)}`,
					name: "待辦事項",
					columnId: "backlog",
					allowManualMove: true,
				},
				{
					id: `step-${Math.random().toString(36).slice(2, 9)}`,
					name: "進行中",
					columnId: "in_progress",
					allowManualMove: true,
				},
				{
					id: `step-${Math.random().toString(36).slice(2, 9)}`,
					name: "評審中",
					columnId: "review",
					allowManualMove: true,
				},
				{
					id: `step-${Math.random().toString(36).slice(2, 9)}`,
					name: "已完成",
					columnId: "trash",
					allowManualMove: true,
				},
			],
		};
		setLocalWorkflows((prev) => [...prev, newWf]);
		setLocalActiveId(newId);
	};

	const handleDeleteWorkflow = (id: string, e: React.MouseEvent) => {
		e.stopPropagation();
		if (READONLY_TEMPLATE_IDS.includes(id)) {
			return;
		}
		setLocalWorkflows((prev) => {
			const filtered = prev.filter((w) => w.id !== id);
			if (localActiveId === id) {
				setLocalActiveId(filtered[0]?.id || "");
			}
			return filtered;
		});
	};

	const handleDuplicateWorkflow = () => {
		if (!currentWorkflow) return;
		const newId = `workflow-${Math.random().toString(36).slice(2, 9)}`;
		const copy: RuntimeWorkflowTemplate = JSON.parse(JSON.stringify(currentWorkflow));
		copy.id = newId;
		copy.name = `${copy.name} (複製)`;
		copy.description = copy.description ? `${copy.description} 的複製版本` : "複製的版本";

		// 重新產生所有 step id 以免重複
		copy.steps = copy.steps.map((s) => ({
			...s,
			id: `step-${Math.random().toString(36).slice(2, 9)}`,
		}));

		setLocalWorkflows((prev) => [...prev, copy]);
		setLocalActiveId(newId);
		showAppToast({ intent: "success", message: `已成功複製工作流為「${copy.name}」` });
	};

	// 編輯欄位更新
	const handleUpdateMeta = (field: "name" | "description", val: string) => {
		if (isReadonly || !currentWorkflow) return;
		setLocalWorkflows((prev) => prev.map((w) => (w.id === localActiveId ? { ...w, [field]: val } : w)));
	};

	// 步驟順序與內容更新
	const handleStepMove = (idx: number, dir: "up" | "down") => {
		if (isReadonly || !currentWorkflow) return;
		const nextSteps = [...currentWorkflow.steps];
		const targetIdx = dir === "up" ? idx - 1 : idx + 1;
		if (targetIdx < 0 || targetIdx >= nextSteps.length) return;

		const temp = nextSteps[idx];
		if (temp && nextSteps[targetIdx]) {
			nextSteps[idx] = nextSteps[targetIdx];
			nextSteps[targetIdx] = temp;
		}

		setLocalWorkflows((prev) => prev.map((w) => (w.id === localActiveId ? { ...w, steps: nextSteps } : w)));
	};

	const handleStepUpdate = (idx: number, field: keyof RuntimeWorkflowStep, val: any) => {
		if (isReadonly || !currentWorkflow) return;
		const nextSteps = [...currentWorkflow.steps];
		const targetStep = nextSteps[idx];
		if (!targetStep) return;

		nextSteps[idx] = {
			...targetStep,
			[field]: val,
		};

		setLocalWorkflows((prev) => prev.map((w) => (w.id === localActiveId ? { ...w, steps: nextSteps } : w)));
	};

	const handleAddStep = () => {
		if (isReadonly || !currentWorkflow) return;
		const nextSteps = [...currentWorkflow.steps];
		nextSteps.push({
			id: `step-${Math.random().toString(36).slice(2, 9)}`,
			name: "新步驟",
			columnId: "in_progress",
			allowManualMove: true,
		});

		setLocalWorkflows((prev) => prev.map((w) => (w.id === localActiveId ? { ...w, steps: nextSteps } : w)));
	};

	const handleDeleteStep = (idx: number) => {
		if (isReadonly || !currentWorkflow) return;
		const nextSteps = currentWorkflow.steps.filter((_, i) => i !== idx);

		setLocalWorkflows((prev) => prev.map((w) => (w.id === localActiveId ? { ...w, steps: nextSteps } : w)));
	};

	// 步驟事件 actions 設定
	const handleToggleStepAction = (
		idx: number,
		actionType: "enable_plan_mode" | "disable_plan_mode" | "auto_start_agent",
	) => {
		if (isReadonly || !currentWorkflow) return;
		const nextSteps = [...currentWorkflow.steps];
		const step = nextSteps[idx];
		if (!step) return;

		const events = step.events ? { ...step.events } : {};
		let onEnter = events.on_enter ? [...events.on_enter] : [];

		const existsIdx = onEnter.findIndex((a) => a.type === actionType);
		if (existsIdx >= 0) {
			onEnter = onEnter.filter((a) => a.type !== actionType);
		} else {
			// enable_plan_mode 與 disable_plan_mode 互斥
			if (actionType === "enable_plan_mode") {
				onEnter = onEnter.filter((a) => a.type !== "disable_plan_mode");
			} else if (actionType === "disable_plan_mode") {
				onEnter = onEnter.filter((a) => a.type !== "enable_plan_mode");
			}
			onEnter.push({ type: actionType });
		}

		events.on_enter = onEnter;
		nextSteps[idx] = {
			...step,
			events,
		};

		setLocalWorkflows((prev) => prev.map((w) => (w.id === localActiveId ? { ...w, steps: nextSteps } : w)));
	};

	// YAML 匯出與匯入
	const handleExportYaml = () => {
		if (!currentWorkflow) return;
		try {
			// 過濾整理出乾淨的 template 資料
			const cleanTemplate = {
				id: currentWorkflow.id,
				name: currentWorkflow.name,
				description: currentWorkflow.description || "",
				steps: currentWorkflow.steps.map((s) => ({
					id: s.id,
					name: s.name,
					columnId: s.columnId,
					allowManualMove: s.allowManualMove !== false,
					...(s.events ? { events: s.events } : {}),
				})),
			};
			const yamlString = yaml.dump(cleanTemplate);
			const blob = new Blob([yamlString], { type: "text/yaml;charset=utf-8;" });
			const url = URL.createObjectURL(blob);
			const link = document.createElement("a");
			link.href = url;
			link.setAttribute("download", `${currentWorkflow.id}.yaml`);
			document.body.appendChild(link);
			link.click();
			document.body.removeChild(link);
			showAppToast({ intent: "success", message: `成功匯出工作流為 ${currentWorkflow.id}.yaml` });
		} catch (err) {
			notifyError(`匯出 YAML 失敗: ${err instanceof Error ? err.message : String(err)}`);
		}
	};

	const handleImportYamlClick = () => {
		fileInputRef.current?.click();
	};

	const handleImportYaml = (event: React.ChangeEvent<HTMLInputElement>) => {
		const file = event.target.files?.[0];
		if (!file) return;

		const reader = new FileReader();
		reader.onload = (e) => {
			const text = e.target?.result as string;
			try {
				const parsed = yaml.load(text) as any;
				if (!parsed || typeof parsed !== "object") {
					throw new Error("無效的 YAML 檔案格式");
				}
				if (!parsed.name) {
					throw new Error("工作流必須包含名稱 (name) 欄位");
				}
				if (!Array.isArray(parsed.steps) || parsed.steps.length === 0) {
					throw new Error("工作流步驟 (steps) 必須是陣列，且不可為空");
				}

				const normalizedSteps = parsed.steps.map((s: any, idx: number) => {
					if (!s.name) {
						throw new Error(`步驟 ${idx + 1} 必須包含步驟名稱 (name)`);
					}
					if (!s.columnId || !["backlog", "in_progress", "review", "trash"].includes(s.columnId)) {
						throw new Error(
							`步驟 ${s.name} 的對應欄位 (columnId) 必須是 backlog, in_progress, review, trash 之一`,
						);
					}
					return {
						id: s.id || `step-${Math.random().toString(36).slice(2, 9)}`,
						name: s.name,
						columnId: s.columnId,
						allowManualMove: s.allowManualMove !== false,
						...(s.events ? { events: s.events } : {}),
					};
				});

				const newId = parsed.id || `workflow-${Math.random().toString(36).slice(2, 9)}`;
				const newWf: RuntimeWorkflowTemplate = {
					id: newId,
					name: parsed.name,
					description: parsed.description || "",
					steps: normalizedSteps,
				};

				setLocalWorkflows((prev) => {
					// 移除原有重複 ID 的 template，以新匯入的取代
					const filtered = prev.filter((w) => w.id !== newId);
					return [...filtered, newWf];
				});
				setLocalActiveId(newId);
				showAppToast({ intent: "success", message: `成功匯入工作流「${newWf.name}」` });
			} catch (err) {
				notifyError(`解析 YAML 失敗: ${err instanceof Error ? err.message : String(err)}`);
			}
		};
		reader.readAsText(file);
		if (fileInputRef.current) {
			fileInputRef.current.value = "";
		}
	};

	const handleSaveAndClose = async () => {
		// 驗證自訂工作流名稱不得為空
		for (const wf of localWorkflows) {
			if (!wf.name.trim()) {
				notifyError("工作流名稱不可為空白");
				return;
			}
			if (wf.steps.length === 0) {
				notifyError(`工作流「${wf.name}」必須包含至少一個步驟`);
				return;
			}
			for (const step of wf.steps) {
				if (!step.name.trim()) {
					notifyError(`工作流「${wf.name}」中的步驟名稱不可為空白`);
					return;
				}
			}
		}

		setIsSaving(true);
		try {
			// 過濾掉唯讀的 template，後端只儲存自訂工作流 template 到 board.workflows 中
			const customWorkflows = localWorkflows.filter((w) => !READONLY_TEMPLATE_IDS.includes(w.id));
			await onSave(customWorkflows, localActiveId);
			setIsSaving(false);
			onOpenChange(false);
		} catch (err) {
			setIsSaving(false);
			notifyError(`儲存工作流設定失敗: ${err instanceof Error ? err.message : String(err)}`);
		}
	};

	return (
		<Dialog
			open={open}
			onOpenChange={(nextOpen) => {
				if (!isSaving) onOpenChange(nextOpen);
			}}
			maxWidth="max-w-4xl"
			contentClassName="w-[90vw] h-[80vh] flex flex-col"
			contentAriaDescribedBy={undefined}
		>
			<DialogHeader title="工作流步驟設定" icon={<Settings size={16} />} />

			<div className="w-full flex flex-row p-0 min-h-0 divide-x divide-border overflow-hidden flex-1 bg-surface-1">
				{/* 左側：工作流清單 */}
				<div className="w-64 bg-surface-2 flex flex-col justify-between shrink-0">
					<div className="flex-1 overflow-y-auto p-2 space-y-1">
						<div className="px-2 py-1 text-[11px] font-semibold text-text-tertiary uppercase tracking-wider">
							工作流模板清單
						</div>
						{localWorkflows.map((wf) => {
							const isActive = wf.id === localActiveId;
							const isWfReadonly = READONLY_TEMPLATE_IDS.includes(wf.id);
							return (
								<button
									key={wf.id}
									type="button"
									onClick={() => handleSelectWorkflow(wf.id)}
									className={cn(
										"flex w-full items-center justify-between gap-2 px-2.5 py-2 text-xs rounded-md text-left transition-colors hover:bg-surface-3",
										isActive
											? "bg-surface-3 text-text-primary font-semibold border border-border"
											: "text-text-secondary",
									)}
								>
									<span className="truncate flex-1" title={wf.name}>
										{wf.name}
									</span>
									<div className="flex items-center gap-1 shrink-0">
										{isWfReadonly ? (
											<span className="text-[9px] bg-surface-4 px-1 rounded text-text-tertiary">內建</span>
										) : (
											<button
												type="button"
												onClick={(e) => handleDeleteWorkflow(wf.id, e)}
												className="p-1 rounded text-text-tertiary hover:text-status-red hover:bg-surface-4"
												title="刪除工作流"
											>
												<Trash2 size={11} />
											</button>
										)}
									</div>
								</button>
							);
						})}
					</div>

					{/* 左側底部按鈕 */}
					<div className="p-3 bg-surface-1 border-t border-border space-y-2">
						<Button variant="default" size="sm" icon={<Plus size={12} />} fill onClick={handleAddWorkflow}>
							新增自訂工作流
						</Button>
						<Button variant="default" size="sm" icon={<Upload size={12} />} fill onClick={handleImportYamlClick}>
							匯入 YAML 模板
						</Button>
						<input
							type="file"
							ref={fileInputRef}
							onChange={handleImportYaml}
							accept=".yaml,.yml"
							className="hidden"
						/>
					</div>
				</div>

				{/* 右側：工作流編輯面板 */}
				<div className="flex-1 bg-surface-1 flex flex-col min-w-0">
					{currentWorkflow ? (
						<div className="flex-1 w-full overflow-y-auto p-4 space-y-4 min-h-0 flex flex-col">
							<div className="flex items-start justify-between w-full">
								<div className="flex-1 max-w-lg space-y-2 w-full">
									<div>
										<label className="text-[11px] font-semibold text-text-secondary uppercase">
											工作流名稱
										</label>
										<input
											value={currentWorkflow.name}
											onChange={(e) => handleUpdateMeta("name", e.target.value)}
											disabled={isReadonly}
											className="mt-1 h-8 w-full rounded-md border border-border bg-surface-2 px-3 text-xs text-text-primary focus:border-border-focus focus:outline-none disabled:opacity-60 disabled:bg-surface-3"
										/>
									</div>
									<div>
										<label className="text-[11px] font-semibold text-text-secondary uppercase">描述</label>
										<textarea
											value={currentWorkflow.description || ""}
											onChange={(e) => handleUpdateMeta("description", e.target.value)}
											disabled={isReadonly}
											rows={2}
											className="mt-1 w-full rounded-md border border-border bg-surface-2 p-2 text-xs text-text-primary focus:border-border-focus focus:outline-none disabled:opacity-60 disabled:bg-surface-3 resize-none"
										/>
									</div>
								</div>
								{isReadonly && (
									<div className="shrink-0 ml-4">
										<Button
											variant="default"
											size="sm"
											icon={<Plus size={12} />}
											onClick={handleDuplicateWorkflow}
										>
											複製為自訂工作流
										</Button>
									</div>
								)}
							</div>

							<div className="space-y-2 w-full">
								<div className="flex items-center justify-between border-b border-border pb-1 w-full">
									<div className="text-[11px] font-semibold text-text-secondary uppercase">步驟清單設定</div>
									{!isReadonly && (
										<Button variant="default" size="sm" icon={<Plus size={12} />} onClick={handleAddStep}>
											新增步驟
										</Button>
									)}
								</div>

								<div className="space-y-2.5">
									{currentWorkflow.steps.map((step, idx) => {
										const hasPlanMode =
											step.events?.on_enter?.some((a) => a.type === "enable_plan_mode") ?? false;
										const hasNoPlanMode =
											step.events?.on_enter?.some((a) => a.type === "disable_plan_mode") ?? false;
										const hasAutoAgent =
											step.events?.on_enter?.some((a) => a.type === "auto_start_agent") ?? false;

										return (
											<div
												key={step.id}
												className="p-3 bg-surface-2 rounded-lg border border-border flex flex-col gap-2 relative transition-shadow hover:shadow-md w-full"
											>
												<div className="flex items-center justify-between gap-3 w-full">
													{/* 順序微調 */}
													<div className="flex flex-col gap-1 shrink-0">
														<button
															type="button"
															disabled={isReadonly || idx === 0}
															onClick={() => handleStepMove(idx, "up")}
															className="p-0.5 rounded hover:bg-surface-3 text-text-tertiary hover:text-text-primary disabled:opacity-30 disabled:pointer-events-none"
															title="向上移動步驟"
														>
															<ArrowUp size={12} />
														</button>
														<button
															type="button"
															disabled={isReadonly || idx === currentWorkflow.steps.length - 1}
															onClick={() => handleStepMove(idx, "down")}
															className="p-0.5 rounded hover:bg-surface-3 text-text-tertiary hover:text-text-primary disabled:opacity-30 disabled:pointer-events-none"
															title="向下移動步驟"
														>
															<ArrowDown size={12} />
														</button>
													</div>

													{/* 步驟名稱 */}
													<div className="flex-1">
														<input
															value={step.name}
															placeholder="例如：程式碼審核..."
															onChange={(e) => handleStepUpdate(idx, "name", e.target.value)}
															disabled={isReadonly}
															className="h-8 w-full rounded-md border border-border bg-surface-1 px-3 text-xs text-text-primary focus:border-border-focus focus:outline-none disabled:opacity-60 disabled:bg-surface-2"
														/>
													</div>

													{/* 對應看板欄位 */}
													<div className="w-36 shrink-0">
														<select
															value={step.columnId}
															onChange={(e) => handleStepUpdate(idx, "columnId", e.target.value)}
															disabled={isReadonly}
															className="h-8 w-full rounded-md border border-border bg-surface-1 px-2.5 text-xs text-text-primary focus:border-border-focus focus:outline-none disabled:opacity-60 disabled:bg-surface-2"
														>
															<option value="backlog">待辦事項 (Backlog)</option>
															<option value="in_progress">進行中 (In Progress)</option>
															<option value="review">評審中 (Review)</option>
															<option value="trash">已完成 (Done)</option>
														</select>
													</div>

													{/* 步驟刪除 */}
													{!isReadonly && (
														<button
															type="button"
															onClick={() => handleDeleteStep(idx)}
															className="p-1.5 rounded text-text-tertiary hover:text-status-red hover:bg-surface-3 shrink-0"
															title="刪除步驟"
														>
															<Trash2 size={13} />
														</button>
													)}
												</div>

												{/* 拖曳設定與事件 Actions */}
												<div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 pl-6 pt-1 border-t border-border/40 text-xs">
													{/* 限制手動拖曳 */}
													<label className="flex items-center gap-1.5 cursor-pointer text-text-secondary hover:text-text-primary">
														<input
															type="checkbox"
															checked={step.allowManualMove !== false}
															onChange={(e) =>
																handleStepUpdate(idx, "allowManualMove", e.target.checked)
															}
															disabled={isReadonly}
															className="rounded border-border text-accent focus:ring-accent bg-surface-1 h-3.5 w-3.5"
														/>
														<span>允許手動拖曳卡片離開</span>
													</label>

													{/* Enter Actions */}
													<div className="flex items-center gap-2 text-text-tertiary">
														<span>進入步驟時觸發動作：</span>
														<div className="flex gap-3">
															<label className="flex items-center gap-1 cursor-pointer text-text-secondary hover:text-text-primary">
																<input
																	type="checkbox"
																	checked={hasPlanMode}
																	onChange={() => handleToggleStepAction(idx, "enable_plan_mode")}
																	disabled={isReadonly}
																	className="rounded border-border text-accent focus:ring-accent bg-surface-1 h-3.5 w-3.5"
																/>
																<span>啟用規劃模式</span>
															</label>
															<label className="flex items-center gap-1 cursor-pointer text-text-secondary hover:text-text-primary">
																<input
																	type="checkbox"
																	checked={hasNoPlanMode}
																	onChange={() => handleToggleStepAction(idx, "disable_plan_mode")}
																	disabled={isReadonly}
																	className="rounded border-border text-accent focus:ring-accent bg-surface-1 h-3.5 w-3.5"
																/>
																<span>禁用規劃模式</span>
															</label>
															<label className="flex items-center gap-1 cursor-pointer text-text-secondary hover:text-text-primary">
																<input
																	type="checkbox"
																	checked={hasAutoAgent}
																	onChange={() => handleToggleStepAction(idx, "auto_start_agent")}
																	disabled={isReadonly}
																	className="rounded border-border text-accent focus:ring-accent bg-surface-1 h-3.5 w-3.5"
																/>
																<span>自動啟動 Agent</span>
															</label>
														</div>
													</div>
													{/* Prompt 範本提示 */}
													<div className="w-full flex flex-col gap-1 mt-1 pl-6">
														<label className="text-[10px] font-semibold text-text-secondary uppercase">
															此步驟預設 Prompt 提示詞範本 (選填)
														</label>
														<textarea
															value={step.promptHint || ""}
															placeholder="例如：請列出具體修改細節與任務清單..."
															onChange={(e) => handleStepUpdate(idx, "promptHint", e.target.value)}
															disabled={isReadonly}
															rows={2}
															className="w-full rounded-md border border-border bg-surface-1 p-2 text-xs text-text-primary focus:border-border-focus focus:outline-none disabled:opacity-60 disabled:bg-surface-2 resize-none font-mono"
														/>
													</div>
												</div>
											</div>
										);
									})}
								</div>
							</div>
						</div>
					) : (
						<div className="flex-1 flex flex-col items-center justify-center text-text-tertiary gap-2">
							<Layers size={32} />
							<span>請選擇或建立一個工作流進行編輯</span>
						</div>
					)}
				</div>
			</div>

			<DialogFooter>
				<div className="flex justify-between w-full">
					<div>
						{currentWorkflow && (
							<Button variant="default" size="sm" icon={<Download size={12} />} onClick={handleExportYaml}>
								匯出當前工作流為 YAML
							</Button>
						)}
					</div>
					<div className="flex gap-2">
						<Button
							variant="default"
							onClick={() => {
								if (!isSaving) onOpenChange(false);
							}}
							disabled={isSaving}
						>
							取消
						</Button>
						<Button variant="primary" onClick={handleSaveAndClose} disabled={isSaving}>
							{isSaving ? "儲存中..." : "確認儲存並更新"}
						</Button>
					</div>
				</div>
			</DialogFooter>
		</Dialog>
	);
}
