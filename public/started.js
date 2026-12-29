/*
 * Says so where the program didn't start, most often because the browser is too old to read it. The program takes these
 * words away as soon as it runs. Written the old way, so that an old browser can read this at least.
 */
window.onload = function () {
  var words = document.getElementById("not-started");
  if (!words) return;
  words.removeAttribute("hidden");
  document.getElementById("page-figure").setAttribute("hidden", "");
};
