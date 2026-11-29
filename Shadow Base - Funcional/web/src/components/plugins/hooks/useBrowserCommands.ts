"use client";

import { useCallback, useRef } from "react";
import { usePluginStore } from "@/store/pluginStore";
import { GHOST_URL } from "@/lib/ghost-url";
import type { ElectronWindow } from "@/store/settingsStore";

function waitForWebviewLoad(wv: any): Promise<void> {
  return new Promise((resolve) => {
    const onStop = () => {
      wv.removeEventListener("did-stop-loading", onStop);
      resolve();
    };
    wv.addEventListener("did-stop-loading", onStop);
    setTimeout(resolve, 15000);
  });
}

/** Normalize URL: add https:// if missing, or search Google for non-URLs */
function normalizeUrl(url: string): string {
  if (!url) return url;
  if (/^(https?|file|data):\/\//i.exec(url)) return url;
  if (url.includes(".") && !url.includes(" ")) return `https://${url}`;
  return `https://www.google.com/search?q=${encodeURIComponent(url)}`;
}

/** Execute a browser command on the webview and return the result */
async function executeCommand(command: string, params: any, wv: any): Promise<any> {
  switch (command) {
    case "navigate": {
      const url = normalizeUrl(params.url || "");
      wv.loadURL(url);
      await waitForWebviewLoad(wv);
      return { url: wv.getURL?.() || url, title: wv.getTitle?.() || "" };
    }
    case "back":
      if (wv.canGoBack?.()) wv.goBack();
      await waitForWebviewLoad(wv);
      return { url: wv.getURL?.() || "", title: wv.getTitle?.() || "" };
    case "forward":
      if (wv.canGoForward?.()) wv.goForward();
      await waitForWebviewLoad(wv);
      return { url: wv.getURL?.() || "", title: wv.getTitle?.() || "" };
    case "reload":
      wv.reload();
      await waitForWebviewLoad(wv);
      return { url: wv.getURL?.() || "", title: wv.getTitle?.() || "" };
    case "click":
      return wv.executeJavaScript(`
        (() => {
          const el = document.querySelector(${JSON.stringify(params.selector)});
          if (!el) return { error: 'Elemento não encontrado: ${params.selector}' };
          el.click();
          return { text: (el.textContent || '').trim().slice(0, 100) };
        })()
      `);
    case "type":
      await wv.executeJavaScript(`
        (() => {
          const el = document.querySelector(${JSON.stringify(params.selector)});
          if (!el) throw new Error('Elemento não encontrado: ${params.selector}');
          el.focus();
          ${params.clear !== false ? `el.value = ''; el.dispatchEvent(new Event('input', { bubbles: true }));` : ''}
          el.value = ${JSON.stringify(params.text || "")};
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
        })()
      `);
      return { ok: true };
    case "scroll":
      return executeScroll(params, wv);
    case "snapshot":
      return executeSnapshot(wv);
    case "screenshot":
      return executeScreenshot(wv);
    case "evaluate":
      return { value: await wv.executeJavaScript(params.script || "null") };
    case "getUrl":
      return { url: wv.getURL?.() || "" };
    case "getTitle":
      return { title: wv.getTitle?.() || "" };
    default:
      return { error: `Comando desconhecido: ${command}` };
  }
}

async function executeScroll(params: any, wv: any): Promise<any> {
  const dir = params.direction || "down";
  const amt = params.amount || 500;
  let dx = 0;
  if (dir === "left") dx = -amt;
  else if (dir === "right") dx = amt;

  let dy = 0;
  if (dir === "up") dy = -amt;
  else if (dir === "down") dy = amt;
  if (params.selector) {
    await wv.executeJavaScript(`
      (() => {
        const target = document.querySelector(${JSON.stringify(params.selector)});
        if (target) target.scrollBy(${dx}, ${dy});
        else window.scrollBy(${dx}, ${dy});
      })()
    `);
  } else {
    await wv.executeJavaScript(`window.scrollBy(${dx}, ${dy})`);
  }
  return { ok: true };
}

async function executeSnapshot(wv: any): Promise<any> {
  const text = await wv.executeJavaScript(`
    (() => {
      const SKIP = new Set(['SCRIPT','STYLE','NOSCRIPT','SVG','IFRAME','LINK','META','HEAD']);
      const walker = document.createTreeWalker(
        document.body,
        NodeFilter.SHOW_TEXT,
        {
          acceptNode(node) {
            const parent = node.parentElement;
            if (!parent) return NodeFilter.FILTER_REJECT;
            if (SKIP.has(parent.tagName)) return NodeFilter.FILTER_REJECT;
            const style = window.getComputedStyle(parent);
            if (style.display === 'none' || style.visibility === 'hidden') return NodeFilter.FILTER_REJECT;
            const t = node.textContent.trim();
            if (!t || t.length < 2) return NodeFilter.FILTER_REJECT;
            return NodeFilter.FILTER_ACCEPT;
          }
        }
      );
      const texts = [];
      let total = 0;
      while (walker.nextNode() && total < 12000) {
        const t = walker.currentNode.textContent.trim();
        texts.push(t);
        total += t.length;
      }
      return texts.join('\\n');
    })()
  `).catch(() => "(não foi possível acessar o conteúdo)");
  return { url: wv.getURL?.() || "", title: wv.getTitle?.() || "", text };
}

async function executeScreenshot(wv: any): Promise<any> {
  try {
    const api = (window as ElectronWindow).electronAPI;
    const wcId = wv.getWebContentsId?.();
    if (!api || !(api as any).webviewCapturePage || !wcId) {
      return { error: "Screenshot não disponível (requer Electron)" };
    }
    const dataUrl = await (api as any).webviewCapturePage(wcId);
    if (!dataUrl) return { error: "Screenshot vazio — página pode não ter conteúdo" };
    return { image: dataUrl.split(",")[1] || "", format: "png" };
  } catch (err: any) {
    return { error: `Screenshot falhou: ${err.message}` };
  }
}

interface UseBrowserCommandsOptions {
  webviewRefsMap: React.RefObject<Record<string, HTMLWebViewElement | null>>;
  webviewReadyMap: React.RefObject<Record<string, boolean>>;
}

export function useBrowserCommands({ webviewRefsMap, webviewReadyMap }: UseBrowserCommandsOptions) {
  const processedCommandsRef = useRef<Set<string>>(new Set());

  const executeBrowserCommand = useCallback(async (
    commandId: string,
    command: string,
    params: any,
    targetPluginId?: string,
  ): Promise<any> => {
    if (processedCommandsRef.current.has(commandId)) {
      console.log('[PluginSidebar] DEDUP — skipping duplicate command:', commandId, command);
      return null;
    }
    processedCommandsRef.current.add(commandId);
    setTimeout(() => processedCommandsRef.current.delete(commandId), 60000);

    const resolvedId = targetPluginId || usePluginStore.getState().activeSidebarPlugin;
    let wv = resolvedId ? (webviewRefsMap.current[resolvedId] as any) : null;

    if (!wv) {
      const gotWv = await new Promise<boolean>((resolve) => {
        let attempts = 0;
        const poll = setInterval(() => {
          attempts++;
          const id = resolvedId || usePluginStore.getState().activeSidebarPlugin;
          if (id && webviewRefsMap.current[id]) { clearInterval(poll); resolve(true); return; }
          if (attempts > 50) { clearInterval(poll); resolve(false); }
        }, 100);
      });
      if (!gotWv) return { error: "Webview não disponível" };
      const id = resolvedId || usePluginStore.getState().activeSidebarPlugin;
      wv = id ? (webviewRefsMap.current[id] as any) : null;
      if (!wv) return { error: "Webview não disponível" };
    }

    const readyPluginId = resolvedId || usePluginStore.getState().activeSidebarPlugin || "";
    if (command !== "navigate" && !webviewReadyMap.current[readyPluginId]) {
      await new Promise<void>((resolve) => {
        if (webviewReadyMap.current[readyPluginId]) return resolve();
        const onReady = () => { wv.removeEventListener("dom-ready", onReady); resolve(); };
        wv.addEventListener("dom-ready", onReady);
        setTimeout(resolve, 10000);
      });
      if (!webviewReadyMap.current[readyPluginId]) {
        return { error: "Webview não ficou pronto em 10s" };
      }
    }

    try {
      return await executeCommand(command, params, wv);
    } catch (err: any) {
      return { error: err.message || String(err) };
    }
  }, [webviewRefsMap, webviewReadyMap]);

  const sendCommandResponse = useCallback(async (commandId: string, result: any) => {
    try {
      const portRes = await fetch(
        `${GHOST_URL}/plugins/shadow-plugin-browser/static/.mcp-port`
      );
      if (portRes.ok) {
        const port = (await portRes.text()).trim();
        if (port) {
          await fetch(`http://127.0.0.1:${port}/command-response`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ commandId, result }),
          });
          return;
        }
      }
    } catch {}
    console.warn("[PluginSidebar] Could not send command response — MCP server unreachable");
  }, []);

  const handleBrowserCommand = useCallback(async (
    commandId: string,
    command: string,
    params: any,
    targetPluginId?: string,
  ) => {
    const result = await executeBrowserCommand(commandId, command, params, targetPluginId);
    if (result !== null) {
      await sendCommandResponse(commandId, result);
    }
  }, [executeBrowserCommand, sendCommandResponse]);

  return { handleBrowserCommand };
}
