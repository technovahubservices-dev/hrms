import {models} from './db.js';
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import dotenv from "dotenv";
dotenv.config();

const SECRET = process.env.JWT_SECRET || "dev-secret-change-me";

export const hash = (pw) => bcrypt.hashSync(pw, 10);
export const compare = (pw, h) => bcrypt.compareSync(pw, h);
export const sign = (user) =>
  jwt.sign({ id: user.id, role: user.role, email: user.email, version:user.sessionVersion||0 }, SECRET, { expiresIn: "7d" });

export function auth(required = true) {
  return async (req, res, next) => {
    const header = req.headers.authorization || "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : null;
    if (!token) {
      if (required) return res.status(401).json({ error: "Not authenticated" });
      return next();
    }
    try {
      req.user = jwt.verify(token, SECRET);
      const current=await models.employees.findOne({id:req.user.id},{role:1,status:1,sessionVersion:1,accountLocked:1}).lean();
      if(!current||current.accountLocked||!['active','onboarding','on_leave'].includes(current.status)||(current.sessionVersion||0)!==(req.user.version||0))return res.status(403).json({error:'Inactive account'});
      req.user.role=current.role;
      next();
    } catch {
      return res.status(401).json({ error: "Invalid token" });
    }
  };
}

export const requireRole = (...roles) => (req, res, next) => {
  if (!req.user || !roles.includes(req.user.role))
    return res.status(403).json({ error: "Forbidden" });
  next();
};
