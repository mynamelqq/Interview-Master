export const diagramGuidance = `svg 的 prompt 必须是完整静态 SVG 源码，无围栏。用单引号写属性，换行按 JSON 转义，文本中的 & 和 < 用 XML 实体。
根元素使用 xmlns='http://www.w3.org/2000/svg' 和 viewBox='0 0 640 360'，高度可调整。只用 g、rect、circle、ellipse、line、path、polygon、polyline、text、tspan、title、desc 和 defs 内的 marker。禁止脚本、style、外部资源、动画、HTML。用 fill、stroke 等属性，箭头仅引用图内 marker。
采用简洁的技术教材插图风格，白底留白、深色文字、轻描边和低饱和色块。用颜色突出关键关系，同一含义保持同色。
根据内容自然选择布局，用位置、分组、层级和连线表达关系。标签优先使用中文，简短清晰，留足间距，避免遮挡、越界和拥挤。标题和图注放在图外。
逐条核对箭头是否从实际起点连到目标，方向与标签一致，途中不穿过文字。必要时在图注说明简化之处。`;
