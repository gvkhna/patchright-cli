"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
var session_exports = {};
__export(session_exports, {
  Session: () => Session,
  renderResolvedConfig: () => renderResolvedConfig
});
module.exports = __toCommonJS(session_exports);
var import_child_process = require("child_process");
var import_fs = __toESM(require("fs"));
var import_net = __toESM(require("net"));
var import_os = __toESM(require("os"));
var import_path = __toESM(require("path"));
var import_socketConnection = require("../utils/socketConnection");
var import_registry = require("./registry");
const DAEMON_STARTUP_TIMEOUT_MS = 180000;
const DAEMON_STOP_TIMEOUT_MS = 60000;
const DAEMON_STOP_POLL_MS = 250;
const LOG_TAIL_BYTES = 64 * 1024;
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
function isProcessAlive(pid) {
  if (!pid || !Number.isInteger(pid))
    return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}
function readLogTail(logPath) {
  if (!logPath)
    return "";
  try {
    const stat = import_fs.default.statSync(logPath);
    if (stat.size <= LOG_TAIL_BYTES)
      return import_fs.default.readFileSync(logPath, "utf-8");
    const fd = import_fs.default.openSync(logPath, "r");
    try {
      const buffer = Buffer.alloc(LOG_TAIL_BYTES);
      import_fs.default.readSync(fd, buffer, 0, LOG_TAIL_BYTES, stat.size - LOG_TAIL_BYTES);
      return `[last ${LOG_TAIL_BYTES} bytes]\n${buffer.toString("utf-8")}`;
    } finally {
      import_fs.default.closeSync(fd);
    }
  } catch {
    return "";
  }
}
function formatDaemonLogReferences(logs) {
  const lines = [];
  if (logs?.stdout)
    lines.push(`stdout log: ${logs.stdout}`);
  if (logs?.stderr)
    lines.push(`stderr log: ${logs.stderr}`);
  return lines.length ? "\n" + lines.join("\n") : "";
}
function formatDaemonLogContents(logs) {
  const stderr = readLogTail(logs?.stderr);
  const stdout = readLogTail(logs?.stdout);
  return (stderr ? "\n" + stderr : "") + (stdout ? "\n" + stdout : "");
}
class Session {
  constructor(sessionFile) {
    this.config = sessionFile.config;
    this.name = this.config.name;
    this._sessionFile = sessionFile;
  }
  isCompatible(clientInfo) {
    return (0, import_socketConnection.compareSemver)(clientInfo.version, this.config.version) >= 0;
  }
  async run(clientInfo, args) {
    if (!this.isCompatible(clientInfo))
      throw new Error(`Client is v${clientInfo.version}, session '${this.name}' is v${this.config.version}. Run

  playwright-cli${this.name !== "default" ? ` -s=${this.name}` : ""} open

to restart the browser session.`);
    const { socket, error: socketError } = await this._connect();
    if (!socket)
      throw new Error(`Browser '${this.name}' is not open.${socketError ? " Error: " + socketError.message : ""}${formatDaemonLogReferences(this.config.logs)} Run

  playwright-cli${this.name !== "default" ? ` -s=${this.name}` : ""} open

to start the browser session.`);
    return await SocketConnectionClient.sendAndClose(socket, "run", { args, cwd: process.cwd() });
  }
  async stop(quiet = false) {
    if (!await this.canConnect()) {
      if (!quiet)
        console.log(`Browser '${this.name}' is not open.`);
      return;
    }
    await this._stopDaemon();
    if (!quiet)
      console.log(`Browser '${this.name}' closed
`);
  }
  async deleteData() {
    await this.stop();
    const dataDirs = await import_fs.default.promises.readdir(this._sessionFile.daemonDir).catch(() => []);
    const matchingEntries = dataDirs.filter((file) => file === `${this.name}.session` || file.startsWith(`ud-${this.name}-`));
    if (matchingEntries.length === 0) {
      console.log(`No user data found for browser '${this.name}'.`);
      return;
    }
    for (const entry of matchingEntries) {
      const userDataDir = import_path.default.resolve(this._sessionFile.daemonDir, entry);
      for (let i = 0; i < 5; i++) {
        try {
          await import_fs.default.promises.rm(userDataDir, { recursive: true });
          if (entry.startsWith("ud-"))
            console.log(`Deleted user data for browser '${this.name}'.`);
          break;
        } catch (e) {
          if (e.code === "ENOENT") {
            console.log(`No user data found for browser '${this.name}'.`);
            break;
          }
          await new Promise((resolve) => setTimeout(resolve, 1e3));
          if (i === 4)
            throw e;
        }
      }
    }
  }
  async _connect() {
    return await new Promise((resolve) => {
      const socket = import_net.default.createConnection(this.config.socketPath, () => {
        resolve({ socket });
      });
      socket.on("error", (error) => {
        if (import_os.default.platform() !== "win32")
          void import_fs.default.promises.unlink(this.config.socketPath).catch(() => {
          }).then(() => resolve({ error }));
        else
          resolve({ error });
      });
    });
  }
  async canConnect() {
    const { socket } = await this._connect();
    if (socket) {
      socket.destroy();
      return true;
    }
    return false;
  }
  static async startDaemon(clientInfo, cliArgs) {
    await import_fs.default.promises.mkdir(clientInfo.daemonProfilesDir, { recursive: true });
    const cliPath = require.resolve("../cli-daemon/program.js");
    const sessionName = (0, import_registry.resolveSessionName)(cliArgs.session);
    const logDir = import_path.default.join(import_os.default.tmpdir(), "patchright-cli-daemon", clientInfo.workspaceDirHash);
    await import_fs.default.promises.mkdir(logDir, { recursive: true });
    const safeSessionName = sessionName.replace(/[^a-zA-Z0-9._-]/g, "_");
    const outLog = import_path.default.join(logDir, `${safeSessionName}.out.log`);
    const errLog = import_path.default.join(logDir, `${safeSessionName}.err.log`);
    const out = import_fs.default.openSync(outLog, "w");
    const err = import_fs.default.openSync(errLog, "w");
    const args = [
      cliPath,
      sessionName
    ];
    if (cliArgs.headed)
      args.push("--headed");
    if (cliArgs.extension)
      args.push("--extension");
    if (cliArgs.browser)
      args.push(`--browser=${cliArgs.browser}`);
    if (cliArgs.persistent)
      args.push("--persistent");
    if (cliArgs.profile)
      args.push(`--profile=${cliArgs.profile}`);
    if (cliArgs.config)
      args.push(`--config=${cliArgs.config}`);
    if (cliArgs.endpoint || process.env.PLAYWRIGHT_CLI_SESSION)
      args.push(`--endpoint=${cliArgs.endpoint || process.env.PLAYWRIGHT_CLI_SESSION}`);
    const child = (0, import_child_process.spawn)(process.execPath, args, {
      detached: true,
      stdio: ["ignore", out, err, "pipe"],
      cwd: process.cwd(),
      env: {
        ...process.env,
        PATCHRIGHT_CLI_DAEMON_HANDSHAKE_FD: "3",
        PATCHRIGHT_CLI_DAEMON_STDOUT_LOG: outLog,
        PATCHRIGHT_CLI_DAEMON_STDERR_LOG: errLog
      }
      // Will be used as root.
    });
    import_fs.default.closeSync(out);
    import_fs.default.closeSync(err);
    let signalled = false;
    const sigintHandler = () => {
      signalled = true;
      child.kill("SIGINT");
    };
    const sigtermHandler = () => {
      signalled = true;
      child.kill("SIGTERM");
    };
    process.on("SIGINT", sigintHandler);
    process.on("SIGTERM", sigtermHandler);
    const handshake = child.stdio[3];
    let handshakeLog = "";
    await new Promise((resolve, reject) => {
      let settled = false;
      const logs = { stdout: outLog, stderr: errLog };
      const finish = (error) => {
        if (settled)
          return;
        settled = true;
        clearTimeout(startupTimeout);
        child.off("close", onClose);
        handshake.off("data", onData);
        handshake.off("error", onHandshakeError);
        if (error)
          reject(error);
        else
          resolve();
      };
      const startupTimeout = setTimeout(() => {
        child.kill("SIGTERM");
        finish(new Error(`Timed out after ${DAEMON_STARTUP_TIMEOUT_MS}ms waiting for daemon startup handshake.${formatDaemonLogReferences(logs)}${formatDaemonLogContents(logs)}`));
      }, DAEMON_STARTUP_TIMEOUT_MS);
      const onData = (data) => {
        handshakeLog += data.toString();
        if (!handshakeLog.includes("<EOF>"))
          return;
        const errorMatch = handshakeLog.match(/### Error\n([\s\S]*)<EOF>/);
        const error = errorMatch ? errorMatch[1].trim() : void 0;
        if (error) {
          const message = error + formatDaemonLogReferences(logs) + formatDaemonLogContents(logs);
          finish(new Error(message));
          return;
        }
        const successMatch = handshakeLog.match(/### Success\nDaemon listening on (.*)\n<EOF>/);
        if (successMatch)
          finish();
      };
      const onHandshakeError = (error) => finish(new Error(`Daemon startup handshake failed: ${error.message}.${formatDaemonLogReferences(logs)}${formatDaemonLogContents(logs)}`));
      const onClose = (code) => {
        if (!signalled) {
          const message = `Daemon process exited with code ${code}` + formatDaemonLogReferences(logs) + formatDaemonLogContents(logs);
          finish(new Error(message));
        }
      };
      handshake.on("data", onData);
      handshake.on("error", onHandshakeError);
      child.on("close", onClose);
    });
    process.off("SIGINT", sigintHandler);
    process.off("SIGTERM", sigtermHandler);
    handshake.destroy();
    child.unref();
    if (cliArgs["endpoint"]) {
      console.log(`### Session \`${sessionName}\` created, attached to \`${cliArgs["endpoint"]}\`.`);
      console.log(`Run commands with: playwright-cli --session=${sessionName} <command>`);
    } else {
      console.log(`### Browser \`${sessionName}\` opened with pid ${child.pid}.`);
    }
  }
  async _stopDaemon() {
    const { socket, error: socketError } = await this._connect();
    if (!socket) {
      console.log(`Browser '${this.name}' is not open.${socketError ? " Error: " + socketError.message : ""}`);
      return;
    }
    let error;
    await SocketConnectionClient.sendAndClose(socket, "stop", {}).catch((e) => error = e);
    if (error && !error?.message?.includes("Session closed"))
      throw error;
    await this._waitForDaemonStopped();
  }
  async _waitForDaemonStopped() {
    const deadline = Date.now() + DAEMON_STOP_TIMEOUT_MS;
    const pid = this.config.pid;
    while (Date.now() < deadline) {
      const alive = isProcessAlive(pid);
      const canConnect = await this.canConnect();
      if (!canConnect && (!pid || !alive))
        return;
      await sleep(DAEMON_STOP_POLL_MS);
    }
    const pidText = pid ? ` pid ${pid}` : "";
    throw new Error(`Timed out after ${DAEMON_STOP_TIMEOUT_MS}ms waiting for daemon${pidText} for browser '${this.name}' to stop.${formatDaemonLogReferences(this.config.logs)}`);
  }
  async deleteSessionConfig() {
    await import_fs.default.promises.rm(this._sessionFile.file).catch(() => {
    });
  }
}
function renderResolvedConfig(config) {
  const channel = config.browser.launchOptions.channel ?? config.browser.browserName;
  const lines = [];
  if (channel)
    lines.push(`  - browser-type: ${channel}`);
  if (!config.cli.persistent)
    lines.push(`  - user-data-dir: <in-memory>`);
  else
    lines.push(`  - user-data-dir: ${config.browser.userDataDir}`);
  lines.push(`  - headed: ${!config.browser.launchOptions.headless}`);
  return lines;
}
class SocketConnectionClient {
  constructor(socket) {
    this._nextMessageId = 1;
    this._callbacks = /* @__PURE__ */ new Map();
    this._connection = new import_socketConnection.SocketConnection(socket);
    this._connection.onmessage = (message) => this._onMessage(message);
    this._connection.onclose = () => this._rejectCallbacks();
  }
  async send(method, params = {}) {
    const messageId = this._nextMessageId++;
    const message = {
      id: messageId,
      method,
      params
    };
    const responsePromise = new Promise((resolve, reject) => {
      this._callbacks.set(messageId, { resolve, reject, method, params });
    });
    const [result] = await Promise.all([responsePromise, this._connection.send(message)]);
    return result;
  }
  static async sendAndClose(socket, method, params = {}) {
    const connection = new SocketConnectionClient(socket);
    try {
      return await connection.send(method, params);
    } finally {
      connection.close();
    }
  }
  close() {
    this._connection.close();
  }
  _onMessage(object) {
    if (object.id && this._callbacks.has(object.id)) {
      const callback = this._callbacks.get(object.id);
      this._callbacks.delete(object.id);
      if (object.error)
        callback.reject(new Error(object.error));
      else
        callback.resolve(object.result);
    } else if (object.id) {
      throw new Error(`Unexpected message id: ${object.id}`);
    } else {
      throw new Error(`Unexpected message without id: ${JSON.stringify(object)}`);
    }
  }
  _rejectCallbacks() {
    for (const callback of this._callbacks.values())
      callback.reject(new Error("Session closed"));
    this._callbacks.clear();
  }
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  Session,
  renderResolvedConfig
});
