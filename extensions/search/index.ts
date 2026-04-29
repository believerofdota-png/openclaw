import { definePluginEntry, type OpenClawPluginApi } from "./api.js";
import { createSearchHttpHandler } from "./src/http.js";

export default definePluginEntry({
  id: "search",
  name: "Search",
  description: "Experimental plugin that mounts multiple Express endpoints behind one Gateway route.",
  register(api: OpenClawPluginApi) {
    api.registerHttpRoute({
      path: "/plugins/search",
      auth: "gateway",
      match: "prefix",
      handler: createSearchHttpHandler(),
    });
  },
});
