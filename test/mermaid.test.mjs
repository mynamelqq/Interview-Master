import assert from "node:assert/strict";
import test from "node:test";
import mermaid from "mermaid";
import { isMermaidBlock, prepareMermaidSource, repairSequenceNotes, splitMermaidCaption } from "../lib/mermaid.ts";

test("flowcharts separate a final caption without requiring a blank line", () => {
  const chart = "flowchart TD\r\n    A[开始 get(key)] --> B[读取桶]";
  for (const caption of ["图注：get 不锁桶", "说明: get(key) 读取桶"]) {
    const source = "```css\r\n" + chart + "\r\n    " + caption + "\r\n```";
    assert.deepEqual(splitMermaidCaption(source), { text: chart, caption });
    assert.equal(prepareMermaidSource(source), chart.replace("[开始 get(key)]", '["开始 get(key)"]'));
  }
  assert.equal(splitMermaidCaption(chart + "\nB --> C[图注：示例]").caption, "");
});

test("flowcharts quote Java method calls even when fenced as less", () => {
  const source = `flowchart TD
    A[线程在 sleep / wait / join 中] --> B[收到 interrupt()]
    E -->|不能| H[Thread.currentThread().interrupt()]
    style H fill:#d5e8d4,stroke:#82b366`;
  assert.equal(isMermaidBlock("less", source), true);
  const fixed = prepareMermaidSource("```less\n" + source + "\n```");
  assert.equal(fixed, source.replace("B[收到 interrupt()]", 'B["收到 interrupt()"]').replace("H[Thread.currentThread().interrupt()]", 'H["Thread.currentThread().interrupt()"]'));
  assert.equal(prepareMermaidSource(fixed), fixed);
});

test("visual center extracts a fenced Java flowchart before trailing instructions and repairs calls", () => {
  const response = [
    "```mermaid",
    "flowchart TD",
    "    A[Java 8 接口增强] --> B{调用或继承的成员类型}",
    "    B -->|默认方法 default| H[使用 接口名.super.方法名()]",
    "    B -->|静态方法 static| K[只能使用 接口名.方法名() 调用]",
    "```",
    "要求：默认方法分支使用两个清晰阶段。不要扩展",
  ].join("\r\n");
  const fixed = prepareMermaidSource(response);
  assert.match(fixed, /^flowchart TD/);
  assert.ok(fixed.includes('H["使用 接口名.super.方法名()"]'));
  assert.ok(fixed.endsWith('K["只能使用 接口名.方法名() 调用"]'));
  assert.equal(prepareMermaidSource("````less\n" + response + "\n````"), fixed);
  assert.equal(prepareMermaidSource(fixed), fixed);
  assert.equal(isMermaidBlock("less", response), true);
});

test("PFAIL flowcharts retain labeled branches and dotted edges before trailing prose", () => {
  const chart = `flowchart TD
    A[目标节点超过 cluster-node-timeout 未收到有效响应] --> B[本节点可标记目标为 PFAIL]
    B --> C[通过 Gossip 传播 PFAIL 报告]
    C --> D[主节点收集其他主节点的有效报告]
    D --> E{报告来自负责槽的主节点，且达到有效主节点数的多数门槛？}
    E -- 否 --> F[维持主观怀疑，继续观察与交换信息]
    E -- 是 --> G[将目标标记为 FAIL]
    G --> H[广播 FAIL，启动故障转移流程]
    B -. 单节点判断 .-> I[PFAIL 不等于集群确认故障]
    E -. 多数门槛 .-> J[只有满足报告条件才确认 FAIL]`;
  const annotated = chart + "\n\n节点超过超时后可以由单个节点先标记 PFAIL；报告经 Gossip 传播。\n这个也是";
  for (const source of [annotated, "```css\n" + annotated + "\n```", "```mermaid\n" + annotated + "\n```"]) {
    assert.equal(isMermaidBlock("css", source), true);
    assert.equal(prepareMermaidSource(source), chart);
  }
  const more = chart + "\n\n节点甲 --> 节点乙[确认故障。]\n\nstyle B fill:#fff";
  assert.equal(prepareMermaidSource(more), more);
  assert.equal(isMermaidBlock("css", ".box { color: red; }"), false);
});

test("preserves special node shapes and non-flowchart code", () => {
  const source = 'graph LR\n A[(DB)] --> B[[run()]] --> C["call()"]';
  assert.equal(prepareMermaidSource(source), source);
  assert.equal(isMermaidBlock("less", ".box { color: red; }"), false);
});

const redis = `sequenceDiagram
    participant P as 生产者
    participant S as Redis Stream
    participant C as 普通消费者
    participant G as 消费者组
    participant C1 as 组内消费者A
    participant C2 as 组内消费者B
    P->>S: 1. XADD 追加消息
    Note over S: 消息按顺序保存
每条消息包含唯一ID和字段
    C->>S: 2. XREAD 按ID读取
    S-->>C: 返回指定位置后的消息
    C->>S: 3. XREAD BLOCK 等待新消息
    S-->>C: 新消息到达后返回
    C1->>G: 4. XREADGROUP 读取
    G->>S: 从Stream获取消息
    S-->>C1: 分配消息给消费者A
    C2->>G: 读取下一批消息
    S-->>C2: 分配其他消息给消费者B
    Note over C1,C2: 同一消费者组内分工消费
    P->>S: 5. 追加消息
    C1->>G: 处理消息
    C1->>G: 6. XACK 确认成功
    G-->>S: 移除该消息的待确认状态
    C2-->>G: 处理失败或消费者异常
    G-->>C1: 7. 检查并重新分配未确认消息
    Note over G: 不同消费者组各自独立消费同一Stream消息`;

test("Redis Stream sequence notes render with explicit line breaks", async () => {
  const fixed = repairSequenceNotes(redis);
  assert.equal(fixed, redis.replace("\n每条消息", "<br/>每条消息"));
  assert.equal((await mermaid.parse(fixed)).diagramType, "sequence");
});

test("sequence note repair preserves Chinese signals, comments and other diagrams", () => {
  for (const source of [
    "sequenceDiagram\nNote right of A: 一<br/>二\n生产者->>服务: 写入",
    "sequenceDiagram\nNote over A: 一\n%% 注释\nA-->>B: 消息",
    "flowchart TD\nNote over A: 一\n第二行",
  ]) assert.equal(repairSequenceNotes(source), source);
});

test("recognizes mislabeled sequences without reclassifying Rust examples", () => {
  assert.equal(isMermaidBlock("rust", redis), true);
  assert.equal(isMermaidBlock("mermaid", "flowchart TD"), true);
  assert.equal(isMermaidBlock("rust", 'let s = "sequenceDiagram\nparticipant P";'), false);
});
