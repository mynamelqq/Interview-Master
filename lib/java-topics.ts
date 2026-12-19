export const topics = [
  {
    slug: "collections",
    title: "集合与对象",
    question: "HashMap 中，两个键的哈希值相同，能断定它们相等吗？",
    choices: ["可以，哈希值就是唯一标识", "不能，还需要比较键是否相等", "可以，只要键类型相同"],
    correct: 1,
    explanation: "哈希值帮助定位候选位置。两个不同对象可能碰巧落入同一位置，最终还要按键的相等语义判断。",
    example:
      "把用户对象作为键存入 Map 后，如果修改了参与哈希计算的字段，下一次查找可能定位到另一个桶。用不可变的用户 ID 作键更稳妥。",
    followup: "为什么重写 equals 时通常也得重写 hashCode？",
    answer: "相等的对象必须返回相同的哈希值。反过来并不成立。",
    source: "https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/Map.html",
  },
  {
    slug: "threads",
    title: "并发与线程池",
    question: "把计数器声明为 volatile，多个线程同时执行 count++ 会怎样？",
    choices: ["保证每次递增都生效", "写入自动排队", "仍可能丢失更新"],
    correct: 2,
    explanation: "可见性和原子性是两件事。递增包含读、加一、写回，两个线程可能读到同一个旧值。",
    example:
      "两个请求都读到 41，然后都写回 42。若需要精确的单变量递增，可用 AtomicInteger.incrementAndGet()。跨变量约束要另行同步。",
    followup: "高并发指标统计可以用 LongAdder 吗？",
    answer: "可以考虑。它分散更新竞争，但并发更新时 sum() 不提供原子快照，不适合作为严格的库存闸门。",
    source:
      "https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/concurrent/package-summary.html",
  },
  {
    slug: "jvm",
    title: "JVM 与垃圾回收",
    question: "G1 的最大暂停时间参数意味着什么？",
    choices: ["收集器尽量达到的目标", "每次停顿的硬上限", "每次回收的固定时长"],
    correct: 0,
    explanation:
      "G1 根据历史成本预测本轮可以回收哪些区域。暂停目标影响选择，但运行时负载、存活对象和可用空间都会影响实际停顿。",
    example:
      "延迟突然升高时，先把 GC 日志时间戳与请求延迟对齐。检查是否有大量对象晋升、疏散失败或频繁的大对象分配。",
    followup: "目标值越小越好吗？",
    answer: "目标过小可能导致回收更频繁、吞吐下降。要同时比较尾延迟、吞吐和 CPU 使用率。",
    source: "https://docs.oracle.com/en/java/javase/21/gctuning/garbage-first-g1-garbage-collector1.html",
  },
  {
    slug: "spring",
    title: "Spring 事务",
    question: "默认代理模式下，同一个对象通过 this 调用事务方法，会新触发事务拦截吗？",
    choices: ["只要方法是 public 就会", "不会经过代理", "加上 REQUIRES_NEW 就会"],
    correct: 1,
    explanation: "事务拦截发生在调用穿过代理时。对象内部的直接调用不会再次走代理，外层已有事务仍可能生效。",
    example:
      "下单方法内部调用独立记账方法时，即便后者标了 REQUIRES_NEW，也可能随下单一起回滚。可将记账逻辑拆到另一个受代理的 Bean。",
    followup: "怎么验证两个操作的事务边界？",
    answer: "写集成测试让外层主动抛异常，结束后从独立事务查询两条记录，核对提交与回滚是否符合预期。",
    source:
      "https://docs.spring.io/spring-framework/reference/data-access/transaction/declarative/annotations.html",
  },
  {
    slug: "mysql",
    title: "MySQL 与索引",
    question: "InnoDB 可重复读下，普通事务的读视图通常何时建立？",
    choices: ["发出 BEGIN 时", "每次普通查询前", "第一次一致性读时"],
    correct: 2,
    explanation:
      "在未显式要求一致性快照时，同一事务中的普通一致性读通常复用第一次读建立的视图。锁定读有不同的可见性规则。",
    example:
      "事务 A 普通查询后，事务 B 更新并提交。若 A 未修改该行，再次普通查询通常仍读到原值。改用 FOR UPDATE 则要考虑锁和当前版本。",
    followup: "改为读已提交会怎样？",
    answer: "每次一致性读建立新快照，第二次查询可能看到 B 已提交的更新。",
    source: "https://dev.mysql.com/doc/refman/8.4/en/innodb-transaction-isolation-levels.html",
  },
  {
    slug: "redis",
    title: "Redis 缓存",
    question: "数据库写入成功，删除缓存失败，怎样降低长期读到旧值的风险？",
    choices: ["只增加缓存容量", "可靠地重试删除并设置过期时间", "无限延长缓存有效期"],
    correct: 1,
    explanation:
      "数据库和缓存是两个独立系统，单次调用可能失败。需要能恢复的失效通知，以及限制旧数据存活时间的机制。",
    example:
      "可将失效事件和业务更新写入同一数据库事务，由后台任务投递、重试并监控积压。缓存写入时设置 TTL，避免永久残留。",
    followup: "成功删缓存后还可能读到旧值吗？",
    answer:
      "可能。慢请求先读出旧值，更新与删除完成后才把旧值写回。可根据业务要求采用版本校验或绕过缓存读取。",
    source: "https://redis.io/docs/latest/commands/expire/",
  },
  {
    slug: "kafka",
    title: "Kafka 消息",
    question: "消费后已写入数据库，但提交消费位点前宕机，恢复后有什么风险？",
    choices: ["重复处理同一消息", "消息一定永久丢失", "Kafka 自动回滚数据库"],
    correct: 0,
    explanation: "数据库提交和消费位点提交分属两个系统。恢复时消费者可能从旧位点重新读取消息。",
    example:
      "把事件 ID 的唯一记录和业务更新放进同一数据库事务。确认成功再提交位点。重复投递时，识别出已完成的事件即可安全跳过。",
    followup: "生产端幂等可以代替这里的去重吗？",
    answer: "不能。生产端幂等减少发送重试导致的重复写入，无法保证外部数据库的业务操作只执行一次。",
    source: "https://kafka.apache.org/41/design/design/",
  },
  {
    slug: "http",
    title: "HTTP 与网络",
    question: "HTTP 中的幂等意味着什么？",
    choices: ["每次响应内容都相同", "每次状态码都相同", "重复相同请求的预期服务端效果与一次相同"],
    correct: 2,
    explanation: "幂等关注请求预期产生的效果。响应状态、日志数量和响应时间都可能不同。",
    example: "第一次删除资源返回 204，第二次返回 404。两次请求完成后资源都不存在，这与删除语义的幂等性一致。",
    followup: "如何让创建订单的 POST 支持安全重试？",
    answer: "约定幂等键，绑定调用者与请求内容，持久化处理状态和结果，用唯一约束防止并发创建。",
    source: "https://www.rfc-editor.org/rfc/rfc9110.html",
  },
  {
    slug: "reliability",
    title: "分布式与容错",
    question: "多个客户端同时遇到依赖超时，哪种重试更能减轻集中冲击？",
    choices: ["立即持续重试", "有限退避并加入随机抖动", "每层服务都重试十次"],
    correct: 1,
    explanation:
      "同一时间失败的客户端如果按固定间隔重试，会同时再次到达。随机抖动可以把请求分散到一个时间窗口。",
    example:
      "先判断错误是否可恢复、操作是否可安全重放。选择一层负责重试，限制次数、总时长和并发量，并观察重试成功率。",
    followup: "为什么不能给每一层都配三次尝试？",
    answer: "如果三层各有三次尝试，最深处可能收到 27 次调用。故障时额外流量会拖慢恢复。",
    source: "https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/",
  },
  {
    slug: "design",
    title: "系统设计",
    question: "突发流量已超过下游容量，此时继续增大等待队列会怎样？",
    choices: ["排队延迟和超时风险上升", "下游吞吐一定翻倍", "能保证请求零丢失"],
    correct: 0,
    explanation: "当到达速率长期高于处理速率，积压会持续增加。队列只能缓冲短暂突发，还需要确定过载策略。",
    example:
      "秒杀入口先限流，按库存和下游处理能力约束排队量。请求过期后及时退出，给支付回调等关键操作预留容量。",
    followup: "如何验证过载保护有效？",
    answer: "逐步提高负载，观察成功吞吐、拒绝率、队列等待时间和尾延迟，确认压力下降后系统可恢复。",
    source: "https://aws.amazon.com/builders-library/using-load-shedding-to-avoid-overload/",
  },
];
