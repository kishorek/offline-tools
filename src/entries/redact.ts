import "../styles.css";
import { getTool } from "../catalog";
import { mountPage } from "../shell";
import { mountRedact } from "../tools/redact";

mountPage(getTool("redact"), mountRedact);
