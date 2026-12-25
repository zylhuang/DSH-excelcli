/**
 * Pure Node.js runner for the ExcelMcp command-line executable.
 *
 * This module deliberately has no DeepSeek Harness imports. It resolves the
 * pinned npm dependency installed beside this package, starts its native
 * executable without a shell, and performs the small amount of collection,
 * timeout, and cancellation work that a model-facing tool needs.
 */

import { spawn } from 'node:child_process'
import { existsSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { createRequire } from 'node:module'
import { isAbsolute, resolve as resolvePath } from 'node:path'

const require = createRequire(import.meta.url)

export const DEFAULT_TIMEOUT_MS = 300_000
export const MIN_TIMEOUT_MS = 1_000
export const MAX_TIMEOUT_MS = 900_000
export const MAX_STDOUT_BYTES = 49_152
export const MAX_STDERR_BYTES = 16_384

/**
 * Find the native executable that belongs to the pinned @sbroenne/excelcli.
 * Resolution goes through the wrapper package, so pnpm's isolated symlinked
 * layout is handled correctly and no PATH or npx lookup is involved.
 *
 * @returns {{ executable: string, version: string, packageName: string }}
 */
export function resolveExcelcli() {
  if (process.platform !== 'win32') {
    throw new Error('excelcli requires Windows and desktop Microsoft Excel; this host is not Windows.')
  }
  if (process.arch !== 'x64' && process.arch !== 'arm64') {
    throw new Error(`excelcli supports Windows x64 and ARM64; this Node.js process is ${process.arch}.`)
  }

  let wrapperFile
  try {
    wrapperFile = require.resolve('@sbroenne/excelcli/package.json')
  } catch (cause) {
    throw new Error('The pinned @sbroenne/excelcli dependency is missing. Reinstall dsh-excelcli with its dependencies.', { cause })
  }

  const wrapper = require(wrapperFile)
  const runtimePackage = `@sbroenne/excelcli-win32-${process.arch}`
  const fromWrapper = createRequire(wrapperFile)
  let executable
  try {
    executable = fromWrapper.resolve(runtimePackage)
  } catch (cause) {
    throw new Error(
      `The pinned ExcelMcp runtime ${runtimePackage}@${wrapper.version} is missing. ` +
      'Reinstall dsh-excelcli with optional dependencies enabled.',
      { cause },
    )
  }

  if (typeof executable !== 'string' || !executable.toLowerCase().endsWith('.exe') || !existsSync(executable)) {
    throw new Error(`The ExcelMcp runtime entry for ${runtimePackage} is not an executable file: ${String(executable)}`)
  }

  return { executable, version: String(wrapper.version), packageName: String(wrapper.name) }
}

/**
 * Create a bounded head collector for one child-process stream.
 * The stream keeps draining after the limit, so the child cannot block on a pipe.
 *
 * @param {number} limitBytes
 */
function createCapture(limitBytes) {
  const chunks = []
  let keptBytes = 0
  let totalBytes = 0
  return {
    append(chunk) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      totalBytes += buffer.length
      if (keptBytes < limitBytes) {
        const take = Math.min(limitBytes - keptBytes, buffer.length)
        if (take > 0) {
          chunks.push(Buffer.from(buffer.subarray(0, take)))
          keptBytes += take
        }
      }
    },
    text() {
      return decodeOutput(Buffer.concat(chunks))
    },
    get truncated() {
      return totalBytes > keptBytes
    },
  }
}

/**
 * ExcelMcp is a .NET console application. On Windows it writes console output
 * in the active OEM code page when stdout is redirected, so Chinese help on a
 * zh-CN system arrives as GBK bytes rather than UTF-8. Prefer strict UTF-8
 * whenever the bytes (possibly cut by our capture limit) are valid UTF-8, and
 * otherwise decode with the code page that matches the host UI locale.
 *
 * @param {Buffer} bytes
 * @returns {string}
 */
export function decodeOutput(bytes, oemEncoding = fallbackOutputEncoding()) {
  for (let trim = 0; trim <= Math.min(3, bytes.length); trim += 1) {
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, bytes.length - trim))
    } catch { /* try the next possible incomplete trailing character, then the OEM code page */ }
  }
  return new TextDecoder(oemEncoding).decode(bytes)
}

/** @returns {string} A WHATWG encoding label for the host's likely OEM code page. */
export function fallbackOutputEncoding() {
  let locale = ''
  try { locale = Intl.DateTimeFormat().resolvedOptions().locale.toLowerCase() } catch { /* default below */ }
  if (locale.startsWith('zh')) return /-(tw|hk|mo)\b/.test(locale) ? 'big5' : 'gb18030'
  if (locale.startsWith('ja')) return 'shift_jis'
  if (locale.startsWith('ko')) return 'euc-kr'
  return 'windows-1252'
}

function abortedError() {
  const error = new Error('excelcli call was aborted')
  error.name = 'AbortError'
  return error
}

/**
 * Run an executable with an argv array, never through a shell.
 *
 * A non-zero exit is a normal structured result. Timeouts also return a
 * structured result after terminating the foreground CLI process. Caller
 * cancellation rejects with an AbortError after the child has settled.
 *
 * @param {string} executable
 * @param {string[]} args
 * @param {{ timeoutMs?: number, signal?: AbortSignal, cwd?: string, env?: NodeJS.ProcessEnv, stdoutLimitBytes?: number, stderrLimitBytes?: number }} [options]
 */
export function runProcess(executable, args, options = {}) {
  const {
    timeoutMs = DEFAULT_TIMEOUT_MS,
    signal,
    cwd = homedir(),
    env = process.env,
    stdoutLimitBytes = MAX_STDOUT_BYTES,
    stderrLimitBytes = MAX_STDERR_BYTES,
  } = options

  if (!Array.isArray(args) || args.some(argument => typeof argument !== 'string')) {
    return Promise.reject(new TypeError('excelcli arguments must be an array of strings'))
  }
  if (!Number.isInteger(timeoutMs) || timeoutMs < MIN_TIMEOUT_MS || timeoutMs > MAX_TIMEOUT_MS) {
    return Promise.reject(new RangeError(`timeoutMs must be an integer from ${MIN_TIMEOUT_MS} to ${MAX_TIMEOUT_MS}`))
  }
  if (signal?.aborted) return Promise.reject(abortedError())

  return new Promise((resolve, reject) => {
    const stdout = createCapture(stdoutLimitBytes)
    const stderr = createCapture(stderrLimitBytes)
    let settled = false
    let timedOut = false
    let aborting = false
    let timeoutTimer
    let killTimer
    let child

    const clearTimers = () => {
      if (timeoutTimer !== undefined) clearTimeout(timeoutTimer)
      if (killTimer !== undefined) clearTimeout(killTimer)
    }

    const stopChild = () => {
      if (child === undefined || child.exitCode !== null || child.signalCode !== null) return
      try { child.kill('SIGTERM') } catch { /* the close/error event reports the outcome */ }
      killTimer = setTimeout(() => {
        if (child.exitCode === null && child.signalCode === null) {
          try { child.kill('SIGKILL') } catch { /* best effort after the graceful timeout */ }
        }
      }, 2_000)
      killTimer.unref?.()
    }

    const onAbort = () => {
      aborting = true
      stopChild()
    }

    const cleanup = () => {
      clearTimers()
      signal?.removeEventListener('abort', onAbort)
    }

    const fail = (error) => {
      if (settled) return
      settled = true
      cleanup()
      reject(error)
    }

    try {
      child = spawn(executable, args, {
        cwd,
        env,
        shell: false,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      })
    } catch (error) {
      fail(new Error(`Could not start excelcli at ${executable}: ${error.message}`, { cause: error }))
      return
    }

    child.stdout.on('data', chunk => stdout.append(chunk))
    child.stderr.on('data', chunk => stderr.append(chunk))

    child.once('error', (error) => {
      fail(new Error(
        `Could not start excelcli at ${executable}: ${error.message}. ` +
        'Confirm that the pinned dependency is installed and desktop Microsoft Excel is available.',
        { cause: error },
      ))
    })

    child.once('close', (code) => {
      if (settled) return
      if (aborting) {
        fail(abortedError())
        return
      }
      settled = true
      cleanup()
      let capturedError = stderr.text()
      if (timedOut) {
        capturedError = `${capturedError}${capturedError === '' ? '' : '\n'}[excelcli plugin] command timed out after ${timeoutMs} ms; the foreground CLI process was stopped.`.trim()
      } else if (code === null) {
        capturedError = `${capturedError}${capturedError === '' ? '' : '\n'}[excelcli plugin] process ended without an exit code.`.trim()
      }
      resolve({
        ok: !timedOut && code === 0,
        exitCode: timedOut ? 124 : (code ?? 1),
        stdout: stdout.text(),
        stderr: capturedError,
        truncated: stdout.truncated || stderr.truncated,
        timedOut,
      })
    })

    signal?.addEventListener('abort', onAbort, { once: true })
    if (signal?.aborted) {
      onAbort()
      return
    }

    timeoutTimer = setTimeout(() => {
      timedOut = true
      stopChild()
    }, timeoutMs)
  })
}

/**
 * Resolve the executable that one tool call (and its service manager) should use.
 *
 * @param {{ cliPath?: string }} [options]
 * @returns {{ executable: string, version?: string, packageName?: string }}
 */
export function resolveExecutable(options = {}) {
  if (options.cliPath !== undefined) {
    if (typeof options.cliPath !== 'string' || !isAbsolute(options.cliPath)) {
      throw new Error('excelcli cliPath must be a non-empty absolute path to an .exe file')
    }
    const executable = resolvePath(options.cliPath)
    if (!existsSync(executable) || !statSync(executable).isFile()) {
      throw new Error(`excelcli cliPath does not name an existing file: ${executable}`)
    }
    return { executable }
  }
  return resolveExcelcli()
}

/**
 * Run the pinned ExcelMcp CLI.
 *
 * @param {string[]} args
 * @param {{ timeoutMs?: number, signal?: AbortSignal, cwd?: string, env?: NodeJS.ProcessEnv, cliPath?: string }} [options]
 */
export function runExcelcli(args, options = {}) {
  try {
    return runProcess(resolveExecutable(options).executable, args, options)
  } catch (error) {
    return Promise.reject(error instanceof Error ? error : new Error(String(error)))
  }
}
