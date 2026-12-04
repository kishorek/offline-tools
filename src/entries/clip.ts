import "../styles.css";
import { getTool } from "../catalog";
import { mountPage } from "../shell";
import { mountClip } from "../tools/clip";

mountPage(getTool("clip-desk"), mountClip);
