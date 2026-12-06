import { Fragment, useSyncExternalStore } from "react";

import { dialogPortalStore } from "./dialog-portal";

export function DialogHost() {
  const entries = useSyncExternalStore(dialogPortalStore.subscribe, dialogPortalStore.getSnapshot);

  if (entries.length === 0) {
    return null;
  }

  return (
    <>
      {entries.map((entry) => (
        <Fragment key={entry.id}>{entry.node}</Fragment>
      ))}
    </>
  );
}
