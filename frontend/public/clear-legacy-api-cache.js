// Earlier service workers stored private responses across sign-outs.
self.addEventListener("activate", (event) => {
  event.waitUntil(caches.delete("api-cache"));
});
