import "../styles.css";
import { getTool } from "../catalog";
import { mountPage } from "../shell";
import { mountUpscale } from "../tools/upscale";

mountPage(getTool("upscale"), mountUpscale);
