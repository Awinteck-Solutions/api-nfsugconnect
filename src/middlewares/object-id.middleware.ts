import { NextFunction, Request, Response } from "express";

/** Router.param handler: rejects ids that are not Mongo ObjectIds before they reach a query. */
export function validObjectId(req: Request, res: Response, next: NextFunction, value: string) {
  if (!/^[a-f0-9]{24}$/i.test(String(value || ""))) {
    res.status(400).json({ status: false, message: "Invalid id" });
    return;
  }
  next();
}
