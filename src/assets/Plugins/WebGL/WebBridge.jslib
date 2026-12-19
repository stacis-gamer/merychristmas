mergeInto(LibraryManager.library, {
  WebBridge_NotifyHover: function (idPtr, labelPtr) {
    var id = typeof UTF8ToString === "function" ? UTF8ToString(idPtr) : "";
    var label = typeof UTF8ToString === "function" ? UTF8ToString(labelPtr) : "";
    if (typeof window !== "undefined" && typeof window.onUnityHoverChange === "function") {
      window.onUnityHoverChange(id, label);
    }
  },
  WebBridge_NotifyInteract: function (idPtr, labelPtr) {
    var id = typeof UTF8ToString === "function" ? UTF8ToString(idPtr) : "";
    var label = typeof UTF8ToString === "function" ? UTF8ToString(labelPtr) : "";
    if (typeof window !== "undefined" && typeof window.onUnityInteract === "function") {
      window.onUnityInteract(id, label);
    }
  }
});