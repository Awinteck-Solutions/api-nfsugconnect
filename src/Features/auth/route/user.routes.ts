import * as express from "express"; 
import {Response, Request} from "express"; 
import { UserController } from "../controllers/user.controller";
import { Notification } from "../enums/notification.enum";
import { Roles } from "../enums/roles.enum";
import path = require("path");
import multer from "multer";
import { upload } from "../../../helpers/uploader";
import { authentification } from "../../../middlewares/authentication.middleware";
import { authorization } from "../../../middlewares/authorization.middleware";
import { UploadController, receiveFile, receiveImage } from "../../access/controllers/upload.controller";
import { validObjectId } from "../../../middlewares/object-id.middleware";

// Extend Express Request to include Multer's file property
interface MulterRequest extends Request {
  file: multer.File;
}

const Router = express.Router();
Router.param("id", validObjectId);
 
// DELETE ACCOUNT
Router.delete("/delete-user/:id",
    authentification,
    (req: Request, res: Response) => { 
        UserController.deleteUser(req,res)
    }
);


// GET ALL USERS
Router.get("/", 
    authentification,
    authorization([Roles.ADMIN]),
    (req: Request, res: Response) => { 
        UserController.getAllUsers(req, res)
    }
);

// GET PROFILE
Router.get("/profile",
    authentification,
    (req: Request, res: Response) => { 
       UserController.profile(req,res)
    }
);


Router.post("/profile-image",
    authentification,
    receiveImage,
    (req: Request, res: Response) => {
        UploadController.image(req, res);
    }
);

Router.post("/upload-file",
    authentification,
    receiveFile,
    (req: Request, res: Response) => {
        UploadController.file(req, res);
    }
);

// UPDATE PROFILE
Router.patch("/update-user",
    authentification,
    (req: MulterRequest, res: Response) => { 
       UserController.updateUser(req,res)
    }
);

// CHANGE PASSWORD
Router.patch("/change-password",
    authentification,
    (req: Request, res: Response) => { 
       UserController.changePassword(req,res)
    }
);

Router.patch("/:id/status",
    authentification,
    authorization([Roles.ADMIN]),
    (req: Request, res: Response) => {
       UserController.updateUserStatus(req,res)
    }
);

// GET SINGLE USERS
Router.get("/:id", 
    authentification,
    authorization([Roles.ADMIN]),
    (req: Request, res: Response) => { 
        UserController.getOneUser(req, res)
    }
);

Router.patch("/update-user/:id",
    authentification,
    authorization([Roles.ADMIN]),
    (req: MulterRequest, res: Response) => { 
        UserController.updateUser(req,res)
    }
);






export default Router;