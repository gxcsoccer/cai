/**
 * BaseAgent - 所有 Agent 的基类
 * 定义了 Agent 的基本接口和生命周期方法
 */
class BaseAgent {
  constructor(name, options = {}) {
    this.name = name;
    this.options = options;
    this.state = 'idle'; // idle, running, completed, failed
    this.result = null;
    this.error = null;
    this.logs = [];
  }

  /**
   * 记录日志
   */
  log(level, message, data = null) {
    const entry = {
      timestamp: new Date().toISOString(),
      level,
      agent: this.name,
      message,
      data
    };
    this.logs.push(entry);
    if (this.options.verbose) {
      console.log(`[${entry.timestamp}] [${level.toUpperCase()}] [${this.name}] ${message}`);
      if (data) console.log(JSON.stringify(data, null, 2));
    }
  }

  /**
   * 执行 Agent 任务的主方法
   * 子类需要重写 _execute 方法
   */
  async execute(input) {
    this.state = 'running';
    this.log('info', `Starting execution`, { input: typeof input === 'string' ? input : '...' });

    try {
      const startTime = Date.now();
      this.result = await this._execute(input);
      const duration = Date.now() - startTime;

      this.state = 'completed';
      this.log('info', `Execution completed in ${duration}ms`);

      return {
        success: true,
        result: this.result,
        duration,
        logs: this.logs
      };
    } catch (err) {
      this.state = 'failed';
      this.error = err;
      this.log('error', `Execution failed: ${err.message}`);

      return {
        success: false,
        error: err.message,
        logs: this.logs
      };
    }
  }

  /**
   * 子类需要重写此方法实现具体逻辑
   */
  async _execute(input) {
    throw new Error('_execute method must be implemented by subclass');
  }

  /**
   * 重置 Agent 状态
   */
  reset() {
    this.state = 'idle';
    this.result = null;
    this.error = null;
    this.logs = [];
  }

  /**
   * 获取 Agent 状态信息
   */
  getStatus() {
    return {
      name: this.name,
      state: this.state,
      hasResult: this.result !== null,
      hasError: this.error !== null,
      logCount: this.logs.length
    };
  }
}

module.exports = BaseAgent;
