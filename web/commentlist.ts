// Non-danmaku comment view: a scrolling, role-coloured chat feed that fills the
// space below the player. Capped + auto-scroll (sticks to the bottom unless the
// user has scrolled up to read). Toggled independently from the danmaku overlay.

import { sanitizeEmojiUrl } from "./url-security.ts"
import { el } from "./dom.ts"
import { AUTHOR_ROLE_COLORS, COMMENT_LIST_DEFAULT_AUTHOR_COLOR } from "./theme.js"

const MAX_ROWS = 200

export const createCommentList = (root, actions: any = {}) => {
  let visible = true
  const list = document.createElement("div")
  list.className = "clist"
  root.append(list)

  const atBottom = () => list.scrollHeight - list.scrollTop - list.clientHeight < 48

  // Render message parts: text nodes + custom-emoji <img>. Falls back to plain
  // text when the relay didn't supply parts.
  const renderText = m => {
    const span = el("span", { className: "clist-text" })
    const parts = m.parts && m.parts.length ? m.parts : [{ t: m.text }]
    const skipText = m.kind === "paid" && m.amount && m.text?.trim() === m.amount.trim()
    for (const p of parts) {
      if (skipText && p.t?.trim() === m.amount.trim()) continue
      if (p.u) {
        const url = sanitizeEmojiUrl(p.u)
        if (!url) {
          if (p.a) span.append(document.createTextNode(p.a))
          continue
        }
        const img = el("img", { className: "clist-emoji" })
        img.src = url
        img.alt = p.a || ""
        img.loading = "lazy"
        span.append(img)
      } else if (p.t) {
        span.append(document.createTextNode(p.t))
      }
    }
    return span
  }

  let actionPanel: any = null
  const closeActions = () => {
    actionPanel?.remove()
    actionPanel = null
  }
  const selectedText = () => {
    try {
      return String(globalThis.getSelection?.()?.toString() || "").trim()
    } catch {
      return ""
    }
  }
  const showActions = (row, m) => {
    closeActions()
    actionPanel = el("div", { className: "clist-actions" }, [
      el("button", {
        type: "button",
        textContent: "NG user",
        onclick: e => {
          e.stopPropagation()
          actions.onBlockUser?.(m.author, m)
          closeActions()
        },
      }),
      el("button", {
        type: "button",
        textContent: "NG word",
        onclick: e => {
          e.stopPropagation()
          actions.onBlockWord?.(selectedText() || m.text, m)
          closeActions()
        },
      }),
    ])
    row.append(actionPanel)
  }

  // Share the handlers across the feed. A long press can outlive the row
  // that started it when the list is trimmed during a burst.
  const messagesByRow = new WeakMap()
  let pressTimer: ReturnType<typeof setTimeout> | undefined
  const cancelPress = () => {
    clearTimeout(pressTimer)
    pressTimer = undefined
  }
  const startPress = e => {
    cancelPress()
    const row = e.currentTarget
    pressTimer = setTimeout(() => {
      if (row.parentNode === list) showActions(row, messagesByRow.get(row))
    }, 550)
  }
  const openMenu = e => {
    cancelPress()
    e.preventDefault()
    showActions(e.currentTarget, messagesByRow.get(e.currentTarget))
  }
  const renderRow = m => {
    const row = el("div", { className: m.kind === "paid" ? "clist-row paid" : "clist-row" })
    if (m.kind === "paid" && m.paidColor) row.style.setProperty("--syc-paid-color", m.paidColor)
    const who = el("span", { className: "clist-author", textContent: m.author || "" })
    who.style.color = AUTHOR_ROLE_COLORS[m.authorType] ?? COMMENT_LIST_DEFAULT_AUTHOR_COLOR
    row.append(who)
    if (m.kind === "paid" && m.amount) {
      row.append(el("span", { className: "clist-amount", textContent: m.amount }))
    }
    row.append(renderText(m))
    messagesByRow.set(row, m)
    row.addEventListener("pointerdown", startPress)
    row.addEventListener("pointerup", cancelPress)
    row.addEventListener("pointercancel", cancelPress)
    row.addEventListener("pointerleave", cancelPress)
    row.addEventListener("contextmenu", openMenu)
    return row
  }

  const api = {
    push(m) {
      api.pushMany([m])
    },
    pushMany(messages) {
      if (!visible || !messages?.length) return
      // Only the last MAX_ROWS valid messages can survive this update.
      // Avoid creating any nodes, image requests or listeners for the rest.
      let first = messages.length
      let count = 0
      while (first && count < MAX_ROWS) {
        if (messages[--first]?.text) count++
      }
      if (!count) return
      const stick = atBottom()
      const fragment = document.createDocumentFragment()
      for (let i = first; i < messages.length; i++) {
        if (messages[i]?.text) fragment.append(renderRow(messages[i]))
      }
      if (count === MAX_ROWS) {
        cancelPress()
        closeActions()
        list.replaceChildren(fragment)
      } else {
        while (list.childElementCount + count > MAX_ROWS) {
          if (actionPanel?.parentNode === list.firstChild) closeActions()
          list.firstChild?.remove()
        }
        list.append(fragment)
      }
      if (stick) list.scrollTop = list.scrollHeight
    },
    clear() {
      cancelPress()
      closeActions()
      list.replaceChildren()
    },
    setVisible(v) {
      visible = !!v
      list.hidden = !visible
      if (!visible) api.clear()
    },
    // test/debug helpers
    get count() {
      return list.childElementCount
    },
    get visible() {
      return visible
    },
  }
  return api
}
