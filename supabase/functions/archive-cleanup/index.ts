import { serveCron } from "../_shared/auth.ts";
import { cleanup } from "./handler.ts";

serveCron(cleanup);
