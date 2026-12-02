/**
 * Landing page behaviour. Deliberately almost nothing: the page is static HTML
 * and CSS, and this exists only so the entry point is a module the build can
 * typecheck.
 */

// Mark the year without shipping a framework to do it.
const stamp = document.querySelector('footer .stamp')
if (stamp && !stamp.textContent?.includes('©')) {
  stamp.insertAdjacentHTML('afterbegin', `<span>© ${new Date().getFullYear()} · </span>`)
}

// Copy the UPI handle on click, because a payment id is the one thing on this
// page a visitor might actually need to move.
for (const el of document.querySelectorAll<HTMLElement>('.handles span')) {
  const text = el.textContent ?? ''
  if (!text.includes('@')) continue
  el.style.cursor = 'copy'
  el.title = 'Click to copy'
  el.addEventListener('click', () => {
    const id = text.split('·').pop()?.trim() ?? text
    void navigator.clipboard?.writeText(id)
    const original = el.textContent
    el.textContent = 'copied'
    window.setTimeout(() => {
      el.textContent = original
    }, 1200)
  })
}
