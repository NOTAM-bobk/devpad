import { Hono } from "hono";
import { z } from "zod";
import { cloudStateShapeError, MAX_CLOUD_STATE_BYTES } from "../../shared/cloud";
import { assertStateSize, getCloudWorkspace, saveCloudWorkspace } from "../lib/cloud";
import { ApiError, parseJson } from "../lib/http";

type Authed = { Bindings: Env; Variables: { userId: string } };

const cloud = new Hono<Authed>();

const saveSchema = z.object({
  state: z.unknown(),
  base_revision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
});

cloud.get("/cloud/state", async (c) => {
  const workspace = await getCloudWorkspace(c.env, c.get("userId"));
  return c.json(workspace);
});

cloud.put("/cloud/state", async (c) => {
  const declared = Number(c.req.header("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > MAX_CLOUD_STATE_BYTES + 64 * 1024) {
    throw new ApiError(413, "This workspace is larger than 8 MB and cannot sync.");
  }
  const body = await parseJson(c.req.raw, saveSchema);
  const shapeError = cloudStateShapeError(body.state);
  if (shapeError) throw new ApiError(400, `Invalid input. ${shapeError}`);
  assertStateSize(body.state);

  const saved = await saveCloudWorkspace(c.env, c.get("userId"), body.state, body.base_revision);
  return c.json(saved);
});

export default cloud;
