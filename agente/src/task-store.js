import crypto from 'node:crypto';

const terminal = new Set(['TASK_STATE_COMPLETED', 'TASK_STATE_CANCELED', 'TASK_STATE_FAILED']);
const id = (prefix) => `${prefix}-${crypto.randomBytes(8).toString('hex')}`;
const now = () => new Date().toISOString();

export function createTaskStore() {
  const tasks = new Map();
  const pauses = new Map();

  function message(role, text, task) {
    return { messageId: id('msg'), role, parts: [{ text }], ...(task ? { taskId: task.id, contextId: task.contextId } : {}) };
  }
  function create(userText) {
    const task = { id: id('task'), contextId: id('context'), status: { state: 'TASK_STATE_SUBMITTED' }, history: [message('ROLE_USER', userText)], artifacts: [] };
    tasks.set(task.id, task);
    return task;
  }
  function setStatus(task, state, text) {
    task.status = { state, ...(text ? { message: message('ROLE_AGENT', text, task) } : {}), timestamp: now() };
    if (task.status.message) task.history.push(task.status.message);
    return task;
  }
  return {
    create,
    get: (taskId) => tasks.get(taskId),
    isTerminal: (task) => terminal.has(task.status.state),
    addUserMessage: (task, text) => task.history.push(message('ROLE_USER', text, task)),
    setStatus,
    addArtifact(task, reservation) {
      task.artifacts.push({ artifactId: id('artifact'), name: 'reserva', parts: [{ text: JSON.stringify(reservation) }] });
    },
    savePause: (taskId, pause) => pauses.set(taskId, pause),
    getPause: (taskId) => pauses.get(taskId),
    clearPause: (taskId) => pauses.delete(taskId),
  };
}
