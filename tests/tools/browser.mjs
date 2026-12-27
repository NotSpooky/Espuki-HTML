// A browser for the tests of the servers: the requests of a page, its stream of changes, its cookies and the address and the
// history of a tab, with the DOM of `dom.mjs`. Only one tab at a time uses the address and the history.

import assert from 'node:assert/strict';
import http from 'node:http';
import https from 'node:https';
import { createInterface } from 'node:readline';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { connect } from '../../client.js';
import { all, openDocument, until } from './dom.mjs';

// Runs a program in the folder of the library, and gives it with the first line that it prints.
export async function start(program, ...given) {
  const child = spawn(program, given, { cwd: fileURLToPath(new URL('../..', import.meta.url)), stdio: ['ignore', 'pipe', 'inherit'] });
  const line = await new Promise((resolve, reject) => {
    createInterface({ input: child.stdout }).once('line', resolve);
    child.once('exit', (status) => reject(new Error(`The program ended with ${status}.`)));
  });
  return { line, stop() { child.removeAllListeners('exit'); child.kill(); } };
}

// Runs each test of an object in a process of its own, all of them at the same time, and gives whether all of them passed.
// The script gets the name of a test after its other arguments.
export async function runApart(tests) {
  const outcomes = await Promise.all(Object.keys(tests).map((name) => new Promise((resolve) => {
    const child = spawn(process.execPath, [...process.argv.slice(1, 3), name], { stdio: 'inherit' });
    child.on('exit', (status) => resolve(status === 0));
  })));
  return outcomes.every((hasPassed) => hasPassed);
}

// Runs the tests of an object one after another, and gives whether all of them passed.
export async function runTests(tests) {
  let failed = 0;
  for (const [name, test] of Object.entries(tests)) {
    try {
      await test();
      console.log(`passed ${name}`);
    } catch (problem) {
      failed += 1;
      console.log(`failed ${name}\n${problem.stack}`);
    }
  }
  return failed === 0;
}

// `secure` has the options of the connections to a site with HTTPS.
export function openBrowser(origin, secure = {}) {
  const site = new URL(origin);
  const { request: open } = site.protocol === 'https:' ? https : http;
  const cookies = new Map();
  const streams = [];

  // The path goes as it is, because a URL would lose its `..`.
  function start(path, { method = 'GET', headers = {} } = {}) {
    const cookie = [...cookies].map(([name, value]) => `${name}=${value}`).join('; ');
    return open({ host: site.hostname, port: site.port, path, method, headers: { ...cookie && { cookie }, ...headers }, agent: false, ...secure });
  }

  function ask(path, { body, ...options } = {}) {
    return new Promise((resolve, reject) => {
      const request = start(path, options);
      request.on('response', (answer) => {
        for (const line of answer.headers['set-cookie'] ?? []) cookies.set(...line.split(';')[0].split('='));
        let text = '';
        answer.setEncoding('utf8');
        answer.on('data', (part) => { text += part; });
        answer.on('end', () => resolve({ status: answer.statusCode, headers: answer.headers, text }));
        answer.on('error', reject);
      });
      request.on('error', reject);
      request.end(body);
    });
  }

  globalThis.EventSource = class {
    #heard = {};

    constructor(path) {
      streams.push(this);
      const fail = () => { if (!this.isClosed) this.#heard.error(); };
      this.path = path;
      this.request = start(path);
      this.request.on('response', (answer) => {
        if (answer.statusCode !== 200) { fail(); return; }
        let rest = '';
        answer.setEncoding('utf8');
        answer.on('data', (part) => {
          const events = (rest + part).split('\n\n');
          rest = events.pop();
          for (const event of events) {
            if (event.startsWith(':') || this.isDeaf) continue;
            const fields = Object.fromEntries(event.split('\n').map((line) => /^(\w+): (.*)$/.exec(line).slice(1)));
            this.#heard[fields.event ?? 'message']({ data: fields.data });
            this.hasPage ||= fields.event === undefined;
          }
        });
        answer.on('close', fail);
      });
      this.request.on('error', fail);
      this.request.end();
    }

    addEventListener(name, hear) { this.#heard[name] = hear; }

    close() { this.isClosed = true; this.request.destroy(); }

    // The network ends the connection.
    cut() { this.request.destroy(); if (!this.isClosed) this.#heard.error(); }
  };
  // A test can put another function here, for a network that fails.
  const network = { send: ask };
  globalThis.fetch = (path, { method, body }) => network.send(path, { method, body, headers: { origin } });
  globalThis.XMLHttpRequest = class {
    #heard = {};

    upload = { addEventListener: (name, hear) => { this.#heard.upload = hear; } };

    open(method, path) { Object.assign(this, { method, path }); }

    addEventListener(name, hear) { this.#heard[name] = hear; }

    async send(file) {
      this.#heard.upload({ loaded: file.size / 2 });
      try {
        const body = Buffer.from(await file.arrayBuffer());
        const { status, text } = await network.send(this.path, { method: this.method, body, headers: { origin, 'content-length': body.length } });
        Object.assign(this, { status, responseText: text });
      } catch {
        this.status = 0;
      }
      this.#heard.loadend();
    }
  };

  let entries = [];
  let goBack = null;
  const outside = [];
  globalThis.addEventListener = (name, hear) => { if (name === 'popstate') goBack = hear; };
  globalThis.scrollTo = () => {};
  globalThis.location = Object.assign(new URL(origin), {
    assign: (address) => outside.push(address),
    replace: (address) => outside.push(address),
    reload: () => outside.push(globalThis.location.href),
  });
  globalThis.history = {
    pushState(state, title, href) { entries.push(href); globalThis.location.href = href; },
    replaceState(state, title, href) { entries[entries.length - 1] = href; globalThis.location.href = href; },
  };

  // A tab with the page at an address, as the server gives it, once its script goes on with it. `meanwhile` is what happens
  // before the script runs, with the document of the server and the element of the page.
  async function openTab(path = '/', meanwhile = () => {}) {
    const answer = await ask(path);
    const [, attributes, head, body] = /<html([^>]*)><head>(.*)<\/head><body>(.*)<\/body>/s.exec(answer.text);
    entries = [origin + path];
    globalThis.location.href = origin + path;
    const root = openDocument(body, head, attributes);
    await meanwhile({ ...answer, root });
    connect(root);
    const stream = streams.at(-1);
    await until(root, () => stream.hasPage, 'the script goes on with the page');
    return {
      root,
      entries: () => entries.map((entry) => entry.slice(origin.length)),
      all: (name) => all(root, name),
      press(text) { return all(root, 'button').concat(all(root, 'a')).find((node) => node.textContent === text).dispatch('click'); },
      back() { entries.pop(); globalThis.location.href = entries.at(-1); goBack(); },
      type(field, text) { field.value = text; field.dispatch('input'); },
      until: (isTrue, what) => until(root, isTrue, what),
    };
  }

  return { ask, goBack: () => goBack(), cookies, network, openTab, outside, streams, close() { for (const stream of streams) stream.close(); } };
}
