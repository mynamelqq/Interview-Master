export const diagramGuidance = `svg 的 prompt 必须是完整静态 SVG 源码，无围栏。用单引号写属性，换行按 JSON 转义，文本中的 & 和 < 用 XML 实体。
根元素使用 xmlns='http://www.w3.org/2000/svg'，按内容设置 viewBox，建议宽 720，高度自适应。只用 g、rect、circle、ellipse、line、path、polygon、polyline、text、tspan、title、desc 和 defs 内的 marker。禁止脚本、style、外部资源、动画、HTML。用 fill、stroke 等属性，箭头仅引用图内 marker。
采用简洁的技术教材插图风格，白底留白、深色文字、轻描边和低饱和色块。用颜色突出关键关系，同一含义保持同色。
自由选择构图：用嵌套区域表示归属，用并列泳道和虚线表示时序，用连续分段表示内部布局，用菱形和分支表示判断，也可组合或另选画法。避免把所有关系都画成上下串联的方框。标签优先使用中文，主要文字约 22，简短清晰，留足间距，避免遮挡、越界和拥挤。标题和图注放在图外。
逐条核对箭头是否从实际起点连到目标，方向与标签一致，途中不穿过文字。必要时在图注说明简化之处。`;
