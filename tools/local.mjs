// The website on this computer with an empty database: http://localhost:8797
process.env.TOOLS ||= new URL("../../tools", import.meta.url).pathname.slice(1);
const { boot } = await import("../tests/launch.test.mjs"); await boot(8797); console.log("http://localhost:8797"); setInterval(() => {}, 1e6);
