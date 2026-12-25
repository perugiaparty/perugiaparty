// The website on this computer with an empty database: http://localhost:8797
process.env.TOOLS ||= new URL("../../tools", import.meta.url).pathname.slice(1);
const { boot } = await import("../tests/launch.test.mjs"); const { DB } = await boot(8797); await DB.prepare((await import("node:fs")).readFileSync(new URL("../migrations/0000_updates_list.sql", import.meta.url), "utf8").replace(/--.*$/gm, "").trim().replace(/;$/, "")).run(); console.log("http://localhost:8797"); setInterval(() => {}, 1e6);
