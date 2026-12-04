import "../styles.css";
import { getTool } from "../catalog";
import { mountPage } from "../shell";
import { mountDenoise } from "../tools/denoise";

mountPage(getTool("denoise"), mountDenoise);
