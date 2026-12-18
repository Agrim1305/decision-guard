// What the index page may show a given viewer. Pure, so it is tested without Forge.
// DEC-103: a decision page the viewer cannot open must not appear, not even its title.

// pages: index rows. visibleIds: Set of page ids the viewer can open (from an as-user Confluence
// search), or null if that search failed. Fails closed: null means no rows at all.
export function visiblePages(pages, visibleIds) {
  if (!pages.length) return { pages: [], hidden: 0, unchecked: false };
  if (!visibleIds) return { pages: [], hidden: pages.length, unchecked: true };
  const shown = pages.filter((p) => visibleIds.has(String(p.pageId)));
  return { pages: shown, hidden: pages.length - shown.length, unchecked: false };
}

// Jira GET /mypermissions?permissions=ADMINISTER response -> is this user a Jira site admin?
export const isAdminResponse = (json) => json?.permissions?.ADMINISTER?.havePermission === true;
