import "../styles.css";
import { getTool } from "../catalog";
import { mountPage } from "../shell";
import { mountCollage } from "../tools/collage";

mountPage(getTool("collage"), mountCollage);
