import "../styles.css";
import { getTool } from "../catalog";
import { mountPage } from "../shell";
import { mountTrace } from "../tools/trace";

mountPage(getTool("trace"), mountTrace);
