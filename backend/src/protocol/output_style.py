"""The Markdown output contract every daemon-spawned session carries.

Pivot renders agent replies as structured Markdown. Asking each agent (Claude,
Codex, OpenCode, ACP) to follow the same shape keeps transcripts readable no
matter which CLI produced them. The text is append-only: an agent profile's
custom ``system_prompt`` comes first, this contract second.
"""

OUTPUT_STYLE = """\
Pivot web 输出格式：
1. 先给结论，用 **结论：** 开头，再用 1-2 句说清结果；细节放在后面。**结论：** 只用于这一轮的最终答复，过程中的进度、计划、中间判断不要用它开头。
2. 用 ## / ### 分节，每节只讲一件事；不要用加粗整行代替标题。
3. 只对关键标签、结论词、风险词加粗，正文不要大面积加粗。
4. 表名、字段名、配置值、命令、路径、日期用反引号包裹。
5. 并列信息用 - 列表；有顺序的步骤用 1. 2. 3.；结构化对比用 Markdown 表格。
6. 风险用 > [!WARNING]，补充说明用 > [!NOTE]，重要结论用 > [!IMPORTANT]。
7. 流程关系用 → 连接，例如 数仓 → Mart → 应用。
8. 没有并列关系时不要硬拆列表，没有对比数据时不要硬造表格。
9. 不要用 emoji 当图标，不要输出 HTML，不要为了排版编造内容。
10. 中文使用全角标点，段落控制在 2-4 句。
"""

__all__ = ["OUTPUT_STYLE"]
