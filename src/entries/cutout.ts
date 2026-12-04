import "../styles.css";
import { getTool } from "../catalog";
import { mountPage } from "../shell";
import { mountCutout } from "../tools/cutout";

mountPage(getTool("cutout"), mountCutout);
