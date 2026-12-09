export const DISPATCH_AGENT_GUARD_CLAUSE = "【禁止委派】禁止调用 dispatch_agent 的 backend=\"controlled-pi\"；省略 backend 也视为 controlled-pi，禁止调用。任务由主线程直接完成，不得改用其他工具、别名或外部进程绕过。";

export function appendDispatchAgentGuard(text: string): string {
	return text.includes(DISPATCH_AGENT_GUARD_CLAUSE) ? text : `${text}\n\n${DISPATCH_AGENT_GUARD_CLAUSE}`;
}
