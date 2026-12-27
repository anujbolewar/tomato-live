import { drain } from "../worker.mjs";
export default async (request) => {
  if (
    !process.env.WORKER_KEY ||
    request.headers.get("authorization") !== "Bearer " + process.env.WORKER_KEY
  )
    return;
  await drain();
};
