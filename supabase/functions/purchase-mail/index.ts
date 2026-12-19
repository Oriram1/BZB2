import { serveCron } from "../_shared/auth.ts";
import { dispatch } from "./handler.ts";

serveCron(dispatch);
