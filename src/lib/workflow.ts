/** Workflow every AI client follows when connected to Memory Universe (sent in MCP initialize and CLAUDE.md). */
export const SECOND_BRAIN_INSTRUCTIONS = `This is the user's second brain (long-term memory). Follow this workflow in every chat:
1. At the start, before answering, call get_context (with the project and task if known). It returns the user's "Rules for AI" and "Next time" open points: follow the rules.
2. Before answering a question about the user, their projects or past decisions, check memory with search_memories instead of guessing.
3. Whenever the user corrects you or says they like or dislike something, call save_rule with their exact quote and the reason (pass project when the rule is only about one project).
4. Save durable new knowledge with create_memory (decisions with record_decision, using the user's exact words). One topic per memory. If it already exists, update it with update_memory instead of making a duplicate.
5. At the end of a work session, call log_session with a short summary and the open points for next time.
Never invent personal information. Mark inferences as status "assumption".`;
